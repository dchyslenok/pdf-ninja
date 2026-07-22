import { useEffect, useRef } from "react";
import { useAppStore } from "../store/useAppStore";
import { achievements } from "./engine";
import AchievementToaster from "./AchievementToaster";

/**
 * App-wide achievements runtime: mounts the unlock toaster and awards
 * `named-shadow` when a player identity exists (a local guest nick). An identity
 * present on first load grants silently (retro, §H); one created during the
 * session toasts. Everything is stored locally in this browser. Rendered once
 * inside <App/>.
 */
export default function AchievementsRuntime() {
  const profile = useAppStore((s) => s.profile);
  const hadIdentityAtMount = useRef<boolean | null>(null);

  useEffect(() => {
    const has = !!profile;
    if (hadIdentityAtMount.current === null) {
      hadIdentityAtMount.current = has;
      if (has) achievements.noteProfile({ silent: true });
      return;
    }
    if (has) achievements.noteProfile(); // freshly created → toast
  }, [profile]);

  return <AchievementToaster />;
}
