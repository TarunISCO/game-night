import { lazy, Suspense, useEffect, useState } from 'react';
import { FpsMeter } from './proto/shared/FpsMeter';

const Table25D = lazy(() => import('./proto/table25d/Table25D'));
const Table3D = lazy(() => import('./proto/table3d/Table3D'));

type Route = 'home' | '25d' | '3d';
const parse = (): Route => {
  const h = window.location.hash.replace('#/', '');
  return h === '25d' || h === '3d' ? h : 'home';
};

export function App() {
  const [route, setRoute] = useState<Route>(parse);
  const [dealId, setDealId] = useState(0);

  useEffect(() => {
    const onHash = () => setRoute(parse());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  if (route === 'home') return <Home />;

  return (
    <div className="stage">
      <header className="topbar">
        <a className="brand" href="#/">
          Game Night
        </a>
        <nav className="tabs">
          <a className={route === '25d' ? 'active' : ''} href="#/25d">
            2.5D
          </a>
          <a className={route === '3d' ? 'active' : ''} href="#/3d">
            3D
          </a>
        </nav>
        <div className="spacer" />
        <FpsMeter />
        <button className="btn" onClick={() => setDealId((d) => d + 1)}>
          Deal again
        </button>
      </header>
      <main className="table-host">
        <Suspense fallback={<div className="loading">Loading table…</div>}>
          {route === '25d' ? <Table25D dealId={dealId} /> : <Table3D dealId={dealId} />}
        </Suspense>
      </main>
    </div>
  );
}

function Home() {
  return (
    <div className="home">
      <h1>Game Night</h1>
      <p className="sub">Table renderer prototypes — compare look, feel and smoothness.</p>
      <div className="choices">
        <a className="choice" href="#/25d">
          <span className="tag">Option A</span>
          <h2>2.5D table</h2>
          <p>
            PixiJS (WebGL 2D). Fixed camera angle with baked lighting and shadows. Lightweight and
            very smooth on phones.
          </p>
        </a>
        <a className="choice" href="#/3d">
          <span className="tag">Option B</span>
          <h2>Full 3D table</h2>
          <p>
            Three.js via React-Three-Fiber. Real lights, shadows and materials. Most premium look,
            heavier on GPU and battery.
          </p>
        </a>
      </div>
      <p className="hint">
        Compare on desktop <em>and</em> your phone (same Wi-Fi: open the “Network” URL printed by
        the dev server). Watch the FPS badge and try portrait + landscape.
      </p>
    </div>
  );
}
