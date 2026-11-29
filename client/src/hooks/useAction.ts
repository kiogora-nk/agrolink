import { useMutation, useQueryClient, type QueryKey } from '@tanstack/react-query';
import { useToast } from '../context/ToastContext';
import { ApiError } from '../services/api';

type Msg = { message?: string };

/**
 * A server action from a button or form: disables itself while pending (no
 * double submits), shows the server's own success or error message, and
 * refreshes the affected data. Success is only shown after the server has
 * actually confirmed the write.
 */
export function useAction<TVars = void, TRes extends Msg = Msg>(
  fn: (vars: TVars) => Promise<TRes>,
  opts: { invalidate?: QueryKey[]; onSuccess?: (res: TRes, vars: TVars) => void; silent?: boolean; confirm?: string } = {},
) {
  const qc = useQueryClient();
  const { notify } = useToast();
  const m = useMutation<TRes, ApiError, TVars>({
    mutationFn: fn,
    onSuccess: async (res, vars) => {
      if (!opts.silent && res?.message) notify(res.message, 'success');
      await Promise.all((opts.invalidate || []).map((key) => qc.invalidateQueries({ queryKey: key })));
      opts.onSuccess?.(res, vars);
    },
    onError: (err) => {
      if (err.status === 401) qc.invalidateQueries({ queryKey: ['me'] });
      notify(err.message || 'Something went wrong. Please try again.', 'error');
    },
  });
  const run = (vars: TVars) => {
    if (m.isPending) return;
    if (opts.confirm && !window.confirm(opts.confirm)) return;
    m.mutate(vars);
  };
  return { ...m, run };
}
