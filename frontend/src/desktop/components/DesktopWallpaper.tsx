import { DESKTOP_Z_INDEX } from "../types/desktop";

/**
 * Original layered atmospheric LATCH Desktop OS wallpaper.
 * Pure local SVG + CSS composition (zero external image dependencies) with
 * subtle architectural light arcs, deep navy depth, restrained cyan horizon
 * accents, and crisp readability behind desktop icon labels.
 */
export function DesktopWallpaper() {
  return (
    <div
      className="desktop-wallpaper"
      style={{ zIndex: DESKTOP_Z_INDEX.BACKGROUND }}
      data-wallpaper="latch-meridian-dark"
      aria-hidden="true"
    >
      <svg
        className="desktop-wallpaper-svg"
        viewBox="0 0 1920 1080"
        preserveAspectRatio="xMidYMid slice"
        xmlns="http://www.w3.org/2000/svg"
      >
        <defs>
          <radialGradient id="latch-wp-core" cx="24%" cy="18%" r="72%">
            <stop offset="0%" stopColor="#142d52" stopOpacity="0.92" />
            <stop offset="48%" stopColor="#091529" stopOpacity="0.96" />
            <stop offset="100%" stopColor="#040812" stopOpacity="1" />
          </radialGradient>
          <radialGradient id="latch-wp-cyan" cx="76%" cy="22%" r="48%">
            <stop offset="0%" stopColor="#22d3ee" stopOpacity="0.16" />
            <stop offset="52%" stopColor="#0ea5e9" stopOpacity="0.06" />
            <stop offset="100%" stopColor="#0ea5e9" stopOpacity="0" />
          </radialGradient>
          <radialGradient id="latch-wp-indigo" cx="54%" cy="88%" r="54%">
            <stop offset="0%" stopColor="#3b82f6" stopOpacity="0.18" />
            <stop offset="55%" stopColor="#1d4ed8" stopOpacity="0.06" />
            <stop offset="100%" stopColor="#0f172a" stopOpacity="0" />
          </radialGradient>
          <linearGradient id="latch-wp-ribbon-a" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#38bdf8" stopOpacity="0.18" />
            <stop offset="50%" stopColor="#3b82f6" stopOpacity="0.07" />
            <stop offset="100%" stopColor="#0f172a" stopOpacity="0" />
          </linearGradient>
          <linearGradient id="latch-wp-ribbon-b" x1="100%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="#22d3ee" stopOpacity="0.12" />
            <stop offset="60%" stopColor="#6366f1" stopOpacity="0.06" />
            <stop offset="100%" stopColor="#020617" stopOpacity="0" />
          </linearGradient>
          <pattern id="latch-wp-grid" width="64" height="64" patternUnits="userSpaceOnUse">
            <path d="M 64 0 L 0 0 0 64" fill="none" stroke="#94a3b8" strokeOpacity="0.045" strokeWidth="1" />
          </pattern>
        </defs>

        <rect width="1920" height="1080" fill="url(#latch-wp-core)" />
        <rect width="1920" height="1080" fill="url(#latch-wp-grid)" />
        <rect width="1920" height="1080" fill="url(#latch-wp-cyan)" />
        <rect width="1920" height="1080" fill="url(#latch-wp-indigo)" />

        {/* Layered sculptural wave ribbons */}
        <path
          d="M -120 760 C 260 540, 620 880, 1080 610 C 1420 410, 1680 510, 2040 310 L 2040 1160 L -120 1160 Z"
          fill="url(#latch-wp-ribbon-a)"
        />
        <path
          d="M -80 420 C 340 210, 740 520, 1220 260 C 1540 90, 1780 180, 2040 90 L 2040 520 C 1660 640, 1340 460, 960 680 C 560 910, 220 670, -80 780 Z"
          fill="url(#latch-wp-ribbon-b)"
        />

        {/* Subtle precision orbital arcs (LATCH identity) */}
        <circle cx="960" cy="540" r="390" fill="none" stroke="#38bdf8" strokeOpacity="0.07" strokeWidth="1.2" />
        <circle cx="960" cy="540" r="560" fill="none" stroke="#60a5fa" strokeOpacity="0.045" strokeWidth="1" strokeDasharray="6 10" />
        <line x1="0" y1="540" x2="1920" y2="540" stroke="#38bdf8" strokeOpacity="0.035" strokeWidth="1" />
      </svg>
      <div className="desktop-wallpaper-vignette" />
    </div>
  );
}
