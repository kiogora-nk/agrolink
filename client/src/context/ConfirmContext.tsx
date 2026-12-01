import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';

type Ask = { message: string; danger: boolean; resolve: (ok: boolean) => void };
type ConfirmFn = (message: string) => Promise<boolean>;

const ConfirmCtx = createContext<ConfirmFn>(async () => false);

// Words that mean "this removes or reverses something": the Yes button turns red.
const DANGER = /\b(delete|void|suspend|cancel|fail|clear|remove|permanently)/i;

/**
 * The site's own "Are you sure?" window. Replaces window.confirm(), which some
 * phone and in-app browsers block silently (the button then did nothing).
 * Usage: const confirm = useConfirm(); if (await confirm('Delete this?')) ...
 */
export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [ask, setAsk] = useState<Ask | null>(null);
  const ref = useRef<HTMLDialogElement>(null);

  const confirm = useCallback<ConfirmFn>(
    (message) =>
      new Promise<boolean>((resolve) => {
        setAsk((prev) => {
          prev?.resolve(false); // a newer question replaces an unanswered one
          return { message, danger: DANGER.test(message), resolve };
        });
      }),
    [],
  );

  const answer = (ok: boolean) => {
    ask?.resolve(ok);
    setAsk(null);
  };

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (ask && !d.open) {
      if (typeof d.showModal === 'function') d.showModal();
      else d.setAttribute('open', '');
    }
    if (!ask && d.open) d.close();
  }, [ask]);

  return (
    <ConfirmCtx.Provider value={confirm}>
      {children}
      <dialog
        ref={ref}
        onCancel={(e) => { e.preventDefault(); answer(false); }}
        aria-labelledby="confirmMsg"
        className="m-auto w-[min(92vw,26rem)] rounded-xl p-0 shadow-2xl backdrop:bg-slate-900/60"
      >
        {ask && (
          <form method="dialog" onSubmit={(e) => { e.preventDefault(); answer(true); }} className="p-5">
            <p id="confirmMsg" className="text-base font-semibold text-slate-900">{ask.message}</p>
            <div className="mt-5 flex justify-end gap-2">
              <button type="button" onClick={() => answer(false)} className="btn-outline" autoFocus>Go back</button>
              <button type="submit" className={ask.danger ? 'btn-danger' : 'btn-primary'}>Yes</button>
            </div>
          </form>
        )}
      </dialog>
    </ConfirmCtx.Provider>
  );
}

export const useConfirm = () => useContext(ConfirmCtx);
