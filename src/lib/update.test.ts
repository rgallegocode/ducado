import { describe, expect, it, vi } from 'vitest';
import { reloadWhenHidden } from './update';

function fakeDoc(state: DocumentVisibilityState) {
  const target = new EventTarget();
  const doc = Object.assign(target, { visibilityState: state });
  const setState = (s: DocumentVisibilityState) => {
    doc.visibilityState = s;
    doc.dispatchEvent(new Event('visibilitychange'));
  };
  return { doc: doc as unknown as Document, setState };
}

describe('reloadWhenHidden', () => {
  it('no recarga mientras la app está a la vista', () => {
    const { doc, setState } = fakeDoc('visible');
    const reload = vi.fn();
    reloadWhenHidden(doc, reload);
    expect(reload).not.toHaveBeenCalled();
    setState('visible');
    expect(reload).not.toHaveBeenCalled();
  });

  it('recarga una sola vez al pasar a segundo plano', () => {
    const { doc, setState } = fakeDoc('visible');
    const reload = vi.fn();
    reloadWhenHidden(doc, reload);
    setState('hidden');
    setState('visible');
    setState('hidden');
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('recarga en el acto si la app ya está en segundo plano', () => {
    const { doc } = fakeDoc('hidden');
    const reload = vi.fn();
    reloadWhenHidden(doc, reload);
    expect(reload).toHaveBeenCalledTimes(1);
  });
});
