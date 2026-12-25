import { useEffect, useRef } from 'react';
import { newDemoHand } from '../shared/demo';
import { Scene25D } from './scene';

export default function Table25D({ dealId }: { dealId: number }) {
  const hostRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<Scene25D | null>(null);

  useEffect(() => {
    const scene = new Scene25D(hostRef.current!);
    sceneRef.current = scene;
    return () => {
      scene.destroy();
      sceneRef.current = null;
    };
  }, []);

  useEffect(() => {
    void sceneRef.current?.deal(newDemoHand());
  }, [dealId]);

  return <div ref={hostRef} style={{ position: 'absolute', inset: 0 }} />;
}
