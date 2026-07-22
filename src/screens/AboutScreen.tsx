import { useEffect, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { AmbientScene } from "../pixi/AmbientScene";
import { BackIcon, LinkedInIcon, FacebookIcon } from "../components/icons";
import authorImg from "../assets/art/author.png";
import "../styles/about.css";

// About — "The Forge": the hand behind the blade. A bare centered
// composition over the blurred menu art (no plates), with the octagon
// clan seal, name, an ember cut, and two links. Ported from art-tmp.
export default function AboutScreen() {
  const navigate = useNavigate();
  const fxRef = useRef<HTMLDivElement>(null);

  // Same katana cursor-trail as the other quiet screens — trail only,
  // no ash/embers/parallax here (see the prototype's about.html).
  useEffect(() => {
    const scene = new AmbientScene();
    scene.init(fxRef.current!, { ash: false, embers: false });
    return () => scene.destroy();
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") navigate("/");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [navigate]);

  return (
    <>
      <h1 className="sr-only">PDF Ninja — about, the forge</h1>

      <div className="scene" aria-hidden="true">
        <div className="layer about-bg" />
        <div className="layer layer--vignette" />
        <div className="layer layer--fx" ref={fxRef} />
      </div>

      <button
        className="btn-icon about-back"
        type="button"
        aria-label="Back to the menu"
        title="Menu"
        onClick={() => navigate("/")}
      >
        <BackIcon />
      </button>

      <main className="smith" role="region" aria-label="About the author">
        <span className="smith__sign">The Forge</span>

        <span className="smith__avatar">
          <img src={authorImg} alt="Dmytro Chyslenok" />
        </span>

        <h2 className="smith__name">Dmytro Chyslenok</h2>
        <p className="smith__role">Forged the design &amp; this game</p>

        <span className="smith__cutline" aria-hidden="true" />

        <div className="smith__links">
          <a
            className="btn-provider"
            href="https://www.linkedin.com/in/dmitry-chyslenok"
            target="_blank"
            rel="noopener noreferrer"
          >
            <LinkedInIcon />
            <span>LinkedIn</span>
          </a>
          <a
            className="btn-provider"
            href="https://www.facebook.com/chislenok"
            target="_blank"
            rel="noopener noreferrer"
          >
            <FacebookIcon />
            <span>Facebook</span>
          </a>
        </div>

        <p className="smith__note">
          PDF Ninja — the night is a blade, swing it
        </p>
      </main>
    </>
  );
}
