import { HashRouter, Routes, Route } from "react-router-dom";
import StartScreen from "./screens/StartScreen";
import AboutScreen from "./screens/AboutScreen";
import GameScreen from "./screens/GameScreen";
import LeaderboardScreen from "./screens/LeaderboardScreen";
import SettingsScreen from "./screens/SettingsScreen";
import AchievementsScreen from "./screens/AchievementsScreen";
import Placeholder from "./screens/Placeholder";
import AchievementsRuntime from "./achievements/AchievementsRuntime";

// App shell & routing (ADR 0002/0003). Every screen is its own route; the
// in-game flows (camera rite, lesson, countdown, game over) are overlays
// inside /game, not routes. Everything runs client-side — scores, records and
// achievements live in the browser. HashRouter keeps deep links working on
// static hosts (e.g. GitHub Pages) with no server-side SPA rewrite.
export default function App() {
  return (
    <HashRouter>
      <Routes>
        <Route path="/" element={<StartScreen />} />
        <Route path="/game" element={<GameScreen />} />
        <Route path="/leaderboard" element={<LeaderboardScreen />} />
        <Route path="/settings" element={<SettingsScreen />} />
        <Route path="/achievements" element={<AchievementsScreen />} />
        <Route path="/about" element={<AboutScreen />} />
        <Route path="*" element={<Placeholder title="Lost" subtitle="No path here yet" />} />
      </Routes>
      {/* Unlock toasts + identity-based grants, present on every screen. */}
      <AchievementsRuntime />
    </HashRouter>
  );
}
