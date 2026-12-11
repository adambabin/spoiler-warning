import { Link, useNavigate, useParams } from 'react-router-dom';
import { useAcceptInvite, useInviteInfo } from '../lib/api';

export default function Invite() {
  const code = useParams().code ?? '';
  const info = useInviteInfo(code);
  const accept = useAcceptInvite();
  const navigate = useNavigate();

  if (info.isLoading) return <p className="muted pad">Checking invite…</p>;
  const i = info.data;
  return (
    <div className="card pad narrow">
      {!i && (<><h1>Invite not found</h1><p className="muted">That link doesn’t match anyone. Ask your friend to send it again.</p></>)}
      {i?.is_self && (<><h1>That’s your own link</h1><p className="muted">Send it to a friend — it connects them to you.</p></>)}
      {i && !i.is_self && i.already_friends && (<><h1>You’re already friends with {i.name}</h1></>)}
      {i && !i.is_self && !i.already_friends && (
        <>
          <h1>{i.name} invited you</h1>
          <p className="muted">You’ll see how each other is watching every game, and when it’s safe to text.</p>
          <button className="btn primary wide" disabled={accept.isPending}
            onClick={() => accept.mutate(code, { onSuccess: () => navigate('/friends', { replace: true }) })}>
            Add {i.name} as a friend
          </button>
          {accept.error && <p className="error" role="alert">{(accept.error as Error).message}</p>}
        </>
      )}
      <p><Link to="/friends">Go to Friends</Link></p>
    </div>
  );
}
