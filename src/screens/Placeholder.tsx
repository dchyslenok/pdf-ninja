import type { CSSProperties } from "react";
import { useNavigate } from "react-router-dom";

interface PlaceholderProps {
  title: string;
  subtitle?: string;
}

// Themed catch-all for the `*` route — an unknown URL lands here ("Lost")
// with a way back to the menu, instead of a blank screen.
export default function Placeholder({ title, subtitle }: PlaceholderProps) {
  const navigate = useNavigate();
  return (
    <main style={styles.wrap}>
      <h1 style={styles.title}>{title}</h1>
      <p style={styles.sub}>{subtitle || "This path leads nowhere"}</p>
      <button className="btn-nav" type="button" onClick={() => navigate("/")}>
        <span>Back to the menu</span>
      </button>
    </main>
  );
}

const styles: Record<string, CSSProperties> = {
  wrap: {
    position: "fixed",
    inset: 0,
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    justifyContent: "center",
    gap: "18px",
    background:
      "radial-gradient(120% 90% at 50% 30%, #101a33 0%, var(--ink) 70%)",
    color: "var(--moon-text)",
    textAlign: "center",
    padding: "24px",
  },
  title: {
    font: "400 clamp(28px, 6vh, 44px)/1.1 var(--font-display)",
    letterSpacing: ".08em",
    textTransform: "uppercase",
    textShadow: "0 2px 0 rgba(4,6,14,.85), 0 0 24px rgba(127,168,216,.3)",
  },
  sub: {
    font: "600 14px/1.4 var(--font-ui)",
    letterSpacing: ".2em",
    textTransform: "uppercase",
    color: "var(--ui-note)",
  },
};
