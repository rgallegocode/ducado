import { ApiError, AuthError, NetworkError, type SheetsClient } from './client';
import {
  allSheets,
  type Cell,
  META_SHEET,
  planUpgrade,
  SCHEMAS,
  SCHEMA_VERSION,
  SPREADSHEET_TITLE,
  type TableName,
  columnLetter,
  dataRange,
  firstRowOfRange,
  rowRange,
} from './sheetSchema';

const SHEETS = 'https://sheets.googleapis.com/v4/spreadsheets';
const DRIVE = 'https://www.googleapis.com/drive/v3/files';
const SPREADSHEET_MIME = 'application/vnd.google-apps.spreadsheet';

/** Cliente real sobre la REST API de Google. Solo usa fetch: sin SDKs, sin servidor. */
export function createGoogleClient(
  getToken: () => Promise<string>,
  onUnauthorized: () => void,
): SheetsClient {
  /** Si el token ha caducado (401), se olvida y se reintenta una vez con uno renovado en silencio. */
  async function call<T>(url: string, init: RequestInit = {}, retry = true): Promise<T> {
    const token = await getToken();
    let res: Response;
    try {
      res = await fetch(url, {
        ...init,
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
          ...init.headers,
        },
      });
    } catch {
      throw new NetworkError();
    }
    if (res.status === 401) {
      onUnauthorized();
      if (retry) return call<T>(url, init, false);
      throw new AuthError();
    }
    if (!res.ok) {
      let message = `${res.status}`;
      try {
        const body = (await res.json()) as { error?: { message?: string } };
        message = body.error?.message ?? message;
      } catch {
        /* sin cuerpo */
      }
      throw new ApiError(res.status, message);
    }
    return (await res.json()) as T;
  }

  const q = (params: Record<string, string>) => new URLSearchParams(params).toString();
  const enc = encodeURIComponent;

  async function writeHeaders(
    id: string,
    sheets: { title: string; headers: string[] }[],
    meta: boolean,
  ) {
    const data = sheets.map((s) => ({
      range: `'${s.title}'!A1:${columnLetter(s.headers.length)}1`,
      values: [s.headers],
    }));
    if (meta)
      data.push({
        range: `'${META_SHEET}'!A2:B2`,
        values: [['versionEsquema', String(SCHEMA_VERSION)]],
      });
    await call(`${SHEETS}/${id}/values:batchUpdate`, {
      method: 'POST',
      body: JSON.stringify({ valueInputOption: 'RAW', data }),
    });
  }

  return {
    async account() {
      const res = await call<{ user: { permissionId: string; emailAddress?: string } }>(
        `https://www.googleapis.com/drive/v3/about?${q({ fields: 'user(permissionId,emailAddress)' })}`,
      );
      return { id: res.user.permissionId, email: res.user.emailAddress ?? '' };
    },

    async findSpreadsheet() {
      const query = `name = '${SPREADSHEET_TITLE}' and mimeType = '${SPREADSHEET_MIME}' and trashed = false`;
      const res = await call<{ files?: { id: string }[] }>(
        `${DRIVE}?${q({ q: query, fields: 'files(id)', orderBy: 'createdTime', pageSize: '10', spaces: 'drive' })}`,
      );
      return res.files?.[0]?.id ?? null;
    },

    async createSpreadsheet() {
      const sheets = allSheets();
      const res = await call<{ spreadsheetId: string }>(SHEETS, {
        method: 'POST',
        body: JSON.stringify({
          properties: { title: SPREADSHEET_TITLE, locale: 'es_ES' },
          sheets: sheets.map((s) => ({
            properties: { title: s.title, gridProperties: { frozenRowCount: 1 } },
          })),
        }),
      });
      await writeHeaders(res.spreadsheetId, sheets, true);
      return res.spreadsheetId;
    },

    async revision(id) {
      const res = await call<{ version?: string }>(
        `${DRIVE}/${enc(id)}?${q({ fields: 'version' })}`,
      );
      return String(res.version ?? '');
    },

    async prepare(id) {
      const readMeta = () =>
        call<{ values?: Cell[][] }>(
          `${SHEETS}/${id}/values/${enc(`'${META_SHEET}'!A2:B`)}?${q({ valueRenderOption: 'UNFORMATTED_VALUE' })}`,
        );
      // Pestañas y versión del esquema a la vez (una espera de red, no dos). Si la pestaña de
      // metadatos aún no existe, su lectura falla y se ignora.
      const [info, early] = await Promise.all([
        call<{ sheets: { properties: { title: string } }[] }>(
          `${SHEETS}/${id}?${q({ fields: 'sheets.properties.title' })}`,
        ),
        readMeta().catch((err: unknown) => err),
      ]);
      const titles = info.sheets.map((s) => s.properties.title);
      let stored: number | null = null;
      if (titles.includes(META_SHEET)) {
        // Si la lectura adelantada falló (p. ej. la pestaña se creó justo entonces), se repite.
        const meta = early instanceof Error ? await readMeta() : (early as { values?: Cell[][] });
        const row = meta.values?.find((r) => r[0] === 'versionEsquema');
        if (row && Number.isFinite(Number(row[1]))) stored = Number(row[1]);
      }

      const plan = planUpgrade(titles, stored);
      if (plan.addSheets.length > 0) {
        await call(`${SHEETS}/${id}:batchUpdate`, {
          method: 'POST',
          body: JSON.stringify({
            requests: plan.addSheets.map((s) => ({
              addSheet: { properties: { title: s.title, gridProperties: { frozenRowCount: 1 } } },
            })),
          }),
        });
      }
      if (plan.writeHeadersAndVersion) await writeHeaders(id, allSheets(), true);
      else if (plan.addSheets.length > 0) await writeHeaders(id, plan.addSheets, false);
      return plan.writeHeadersAndVersion ? SCHEMA_VERSION : (stored ?? SCHEMA_VERSION);
    },

    async readTables(id, tables) {
      const params = new URLSearchParams({
        valueRenderOption: 'UNFORMATTED_VALUE',
        dateTimeRenderOption: 'FORMATTED_STRING',
      });
      for (const t of tables) params.append('ranges', dataRange(SCHEMAS[t]));
      const res = await call<{ valueRanges: { values?: Cell[][] }[] }>(
        `${SHEETS}/${id}/values:batchGet?${params}`,
      );
      const out = {} as Record<TableName, Cell[][]>;
      tables.forEach((t, i) => (out[t] = res.valueRanges[i]?.values ?? []));
      return out;
    },

    async appendRows(id, table, rows) {
      const schema = SCHEMAS[table];
      const range = `'${schema.sheet}'!A1:${columnLetter(schema.headers.length)}1`;
      const res = await call<{ updates: { updatedRange: string } }>(
        `${SHEETS}/${id}/values/${enc(range)}:append?${q({ valueInputOption: 'RAW', insertDataOption: 'INSERT_ROWS' })}`,
        { method: 'POST', body: JSON.stringify({ values: rows }) },
      );
      const first = firstRowOfRange(res.updates.updatedRange);
      if (first === null) throw new ApiError(500, 'Respuesta de append inesperada');
      return first;
    },

    async updateRows(id, updates) {
      if (updates.length === 0) return;
      await call(`${SHEETS}/${id}/values:batchUpdate`, {
        method: 'POST',
        body: JSON.stringify({
          valueInputOption: 'RAW',
          data: updates.map((u) => ({
            range: rowRange(SCHEMAS[u.table], u.row),
            values: [u.values],
          })),
        }),
      });
    },

    async clearRows(id, rows) {
      if (rows.length === 0) return;
      await call(`${SHEETS}/${id}/values:batchClear`, {
        method: 'POST',
        body: JSON.stringify({ ranges: rows.map((r) => rowRange(SCHEMAS[r.table], r.row)) }),
      });
    },
  };
}
