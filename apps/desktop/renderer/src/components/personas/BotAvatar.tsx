import type { FusePersonaId } from '@fuse/shared';
import type { ReactNode } from 'react';

/**
 * The three characters, drawn by hand as vectors. The body is 154 by 261 from 0,0, and what a character wears or
 * holds stands out of it.
 */
const DRAWINGS: Record<FusePersonaId, ReactNode> = {
  // Glasses, a scarf, and notes with a pencil: asks, and writes the spec.
  mentor: (
    <>
      <rect x="0" y="0" width="154" height="261" rx="77" fill="#f99f0f" className="bot-edge"/>
      <rect x="46.5" y="60" width="18.5" height="36.5" rx="9.2" fill="#fff" />
      <rect x="89" y="60" width="18.5" height="36.5" rx="9.2" fill="#fff" />
      <g fill="none" stroke="#26272b" strokeWidth="5" strokeLinecap="round">
        <circle cx="44" cy="78.5" r="26"/>
        <circle cx="109.5" cy="78.5" r="26"/>
        <path d="M70 76q7-4 13.5 0M-2 75.500h20M136 75.500h20"/>
      </g>
      <path fill="#303135" d="M0 115q40 15 80 16 38-1 74-16 6 1 4 12l1 11q-40 19-77 20-44-2-85-17-2-3 0-12-2-10 3-14z" className="bot-edge"/>
      <path fill="#1d1e21" d="M84 130h14v58h-14z" />
      <path d="M86 188v8M92 188v8" fill="none" stroke="#26272b" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"/>
      <path fill="#303135" d="M89 128q14 6 27-2l6 64-29-2z" stroke="#17181a" strokeWidth="1.5"/>
      <path d="M95 189l-1 9M102 190v9M109 190v9M116 190l1 8" fill="none" stroke="#26272b" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"/>
      <g transform="translate(145 139) rotate(21)">
        <rect x="0" y="0" width="65" height="85" rx="5" fill="#fff" stroke="#26272b" strokeWidth="4" strokeLinejoin="round"/>
        <path d="M19 12h24M9 26h14M14 34h26M18 42h34M18 50h22M9 58h14M14 66h34M18 74h22" fill="none" stroke="#26272b" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"/>
      </g>
      <g transform="translate(221 177) rotate(28)">
        <rect x="-6" y="-4" width="12" height="12" rx="5" fill="#26272b" className="bot-edge"/>
        <rect x="-6" y="7" width="12" height="3" rx="0" fill="#f1f1f3" />
        <rect x="-6" y="10" width="12" height="42" rx="0" fill="#26272b" className="bot-edge"/>
        <path fill="#fff" d="M-5 53H5L0 68z" stroke="#26272b" strokeWidth="3" strokeLinejoin="round"/>
        <path fill="#26272b" d="M-2.5 62h5L0 69z" />
      </g>
    </>
  ),
  // A window and a wrench: builds.
  agent: (
    <>
      <rect x="0" y="0" width="154" height="261" rx="77" fill="#2bb673" className="bot-edge"/>
      <rect x="46.5" y="60" width="18.5" height="36.5" rx="9.2" fill="#fff" />
      <rect x="89" y="60" width="18.5" height="36.5" rx="9.2" fill="#fff" />
      <path fill="#fff" d="M0 116l74 26-21 23zM154 116l-74 26 21 23z" />
      <path fill="#26272b" d="M71 156.500h13l6.5 11.5-6.5 11.500h-13l-6.5-11.500zM77.5 162a6 6 0 1 0 0 12 6 6 0 1 0 0-12z" fillRule="evenodd" stroke="#26272b" strokeWidth="2" strokeLinejoin="round"/>
      <g transform="translate(109 169) rotate(-19.5)">
        <rect x="0" y="0" width="90" height="74" rx="7" fill="#fff" stroke="#26272b" strokeWidth="4" strokeLinejoin="round"/>
        <path fill="#26272b" d="M0 16V7q0-7 7-7h76q7 0 7 7v9z" />
        <circle cx="9" cy="8.5" r="3" fill="#fa7a2c" />
        <circle cx="18" cy="8.5" r="3" fill="#fbb03b" />
        <circle cx="27" cy="8.5" r="3" fill="#23b5a8" />
        <rect x="10" y="23" width="70" height="18" rx="0" fill="#c9cad0" />
        <rect x="56" y="47" width="24" height="20" rx="0" fill="#c9cad0" />
        <path fill="#d5d6db" d="M10 47h40v4h-40zM10 54h40v4h-40zM10 61h28v4h-28z" />
      </g>
      <g transform="translate(112 204) rotate(37)">
        <path fill="#4d4e54" d="M-9-9A13 13 0 0 1 11-6H55A13 13 0 0 1 75-9L64-3V3L75 9A13 13 0 0 1 55 6H11A13 13 0 0 1-9 9L2 3V-3z" stroke="#26272b" strokeWidth="4" strokeLinejoin="round"/>
      </g>
    </>
  ),
  // Binoculars and a checklist: looks at the result.
  bot: (
    <>
      <rect x="0" y="0" width="154" height="261" rx="77" fill="#3987e5" className="bot-edge"/>
      <rect x="46.5" y="60" width="18.5" height="36.5" rx="9.2" fill="#fff" />
      <rect x="89" y="60" width="18.5" height="36.5" rx="9.2" fill="#fff" />
      <path d="M-1 114Q22 146 50 156M155 114q-23 32-51 42" fill="none" stroke="#26272b" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round"/>
      <rect x="66" y="154" width="24" height="24" rx="0" fill="#26272b" />
      <g transform="">
        <path fill="#26272b" d="M58 140q-5 1-6 10L39 180a17 17 0 1 0 33 7V149q0-9-7-9z" />
        <circle cx="55" cy="187.5" r="12.5" fill="#35605e" />
        <path d="M47 186q1-7 8-8" fill="none" stroke="#b9d6d3" strokeWidth="2.6" strokeLinecap="round"/>
      </g>
      <g transform="matrix(-1 0 0 1 155.5 0)">
        <path fill="#26272b" d="M58 140q-5 1-6 10L39 180a17 17 0 1 0 33 7V149q0-9-7-9z" />
        <circle cx="55" cy="187.5" r="12.5" fill="#35605e" />
        <path d="M47 186q1-7 8-8" fill="none" stroke="#b9d6d3" strokeWidth="2.6" strokeLinecap="round"/>
      </g>
      <g transform="translate(152 137) rotate(23)">
        <rect x="0" y="0" width="66" height="85" rx="6" fill="#26272b" className="bot-edge"/>
        <rect x="6" y="10" width="54" height="69" rx="1" fill="#f3f3f5" />
        <path fill="#c5c6cc" d="M46 79l14-13v13z" />
        <rect x="17" y="-4" width="33" height="13" rx="3" fill="#26272b" />
        <circle cx="33" cy="-7" r="5" fill="none" stroke="#26272b" strokeWidth="4" className="bot-line"/>
        <path fill="#fbb03b" d="M21 13.500l2.9 6.3 6.9.8-5.1 4.7 1.4 6.8-6.1-3.4-6.1 3.4 1.4-6.8-5.1-4.7 6.9-.8z" />
      </g>
    </>
  ),
};

/** Decoration next to a persona's name, so it has no label of its own. */
export function BotAvatar({
  persona,
  size = 36,
  lit = false,
}: {
  persona: FusePersonaId;
  /** Pixels, or a CSS length. */
  size?: number | string;
  /** With a light around it, for the one that works or is picked. */
  lit?: boolean;
}) {
  return (
    <svg
      aria-hidden="true"
      style={{ width: size, height: size }}
      viewBox="-73 -37 300 300"
      className={`bot-avatar shrink-0 overflow-visible ${lit ? 'bot-lit' : ''}`}
    >
      {DRAWINGS[persona]}
    </svg>
  );
}
