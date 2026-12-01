import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';

type Ask =
  | { kind: 'confirm'; message: string; danger: boolean; resolve: (ok: boolean) => void }
  | { kind: 'password'; message: string; danger: boolean; resolve: (password: string | null) => void };
type ConfirmFn = (message: string) => Promise<boolean>;
type PasswordFn = (message: string) => Promise<string | null>;

const ConfirmCtx = createContext<{ confirm: ConfirmFn; askPassword: PasswordFn }>({
  confirm: async () => false,
  askPassword: async () => null,
});

// Words that mean "this removes or reverses something": the Yes button turns red.
const DANGER = /\b(delete|void|suspend|cancel|fail|clear|remove|permanently|revoke)/i;

/**
 * The site's own "Are you sure?" window. Replaces window.confirm(), which some
 * phone and in-app browsers block silently (the button then did nothing).
 * Also asks for the password again before very sensitive actions.
 *   const confirm = useConfirm();      if (await confirm('Delete this?')) ...
 *   const askPassword = useAskPassword(); const pw = await askPassword('Appoint an admin?');
 */
export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [ask, setAsk] = useState<Ask | null>(null);
  const [password, setPassword] = useState('');
  const ref = useRef<HTMLDialogElement>(null);

  const replace = (next: Ask) =>
    setAsk((prev) => {
      // A newer question replaces an unanswered one.
      if (prev?.kind === 'confirm') prev.resolve(false);
      if (prev?.kind === 'password') prev.resolve(null);
      return next;
    });
  const confirm = useCallback<ConfirmFn>((message) => new Promise((resolve) => replace({ kind: 'confirm', message, danger: DANGER.test(message), resolve })), []);
  const askPassword = useCallback<PasswordFn>((message) => new Promise((resolve) => {
    setPassword('');
    replace({ kind: 'password', message, danger: DANGER.test(message), resolve });
  }), []);

  const answer = (ok: boolean) => {
    if (ask?.kind === 'confirm') ask.resolve(ok);
    if (ask?.kind === 'password') ask.resolve(ok && password ? password : null);
    setPassword('');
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
    <ConfirmCtx.Provider value={{ confirm, askPassword }}>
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
            {ask.kind === 'password' && (
              <div className="mt-3">
                <label htmlFor="reauthPw" className="label">Your password</label>
                <input id="reauthPw" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} className="input" autoFocus />
                <p className="mt-1 text-xs text-slate-500">This is a sensitive action, so please confirm it is really you.</p>
              </div>
            )}
            <div className="mt-5 flex justify-end gap-2">
              <button type="button" onClick={() => answer(false)} className="btn-outline" autoFocus={ask.kind === 'confirm'}>Go back</button>
              <button type="submit" disabled={ask.kind === 'password' && !password} className={ask.danger ? 'btn-danger' : 'btn-primary'}>
                {ask.kind === 'password' ? 'Confirm' : 'Yes'}
              </button>
            </div>
          </form>
        )}
      </dialog>
    </ConfirmCtx.Provider>
  );
}

export const useConfirm = () => useContext(ConfirmCtx).confirm;
export const useAskPassword = () => useContext(ConfirmCtx).askPassword;
