import { lazy, Suspense, useSyncExternalStore, useState } from 'react';
import { FpsMeter } from './table/FpsMeter';

const Table3D = lazy(() => import('./table/Table3D'));
const OnlinePoker = lazy(() => import('./poker/OnlinePoker'));

function subscribeHash(change: () => void) {
  window.addEventListener('hashchange', change);
  return () => window.removeEventListener('hashchange', change);
}

export function App() {
  const hash = useSyncExternalStore(subscribeHash, () => window.location.hash);
  if (hash === '#/demo' || hash === '#/3d') return <Demo />;
  const invite = /^#\/room\/([a-zA-Z0-9_-]+)$/.exec(hash)?.[1] ?? null;
  return (
    <Suspense fallback={<p className="online-notice">Loading lobby…</p>}>
      <OnlinePoker invite={invite} />
    </Suspense>
  );
}

function Demo() {
  const [dealId, setDealId] = useState(0);

  return (
    <div className="stage">
      <header className="topbar">
        <h1 className="brand">Game Night</h1>
        <div className="spacer" />
        <a className="btn secondary" href="#/">
          Poker lobby
        </a>
        <FpsMeter />
        <button className="btn" onClick={() => setDealId((d) => d + 1)}>
          Deal again
        </button>
      </header>
      <main className="table-host">
        <Suspense fallback={<div className="loading">Loading table…</div>}>
          <Table3D dealId={dealId} />
        </Suspense>
      </main>
    </div>
  );
}
