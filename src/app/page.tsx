'use client';

import { EngineView } from '@/components/EngineView';
import { demoCity } from '@/cities/demo/city';

export default function Home() {
  return <EngineView city={demoCity} />;
}
