import React from 'react';
import { getQuotaVisualState } from '../core/logic';
import type { RobotAnimationState } from '../types/apiks';

interface RobotAvatarProps {
  remainingPct: number | null;
  animation: RobotAnimationState;
  size?: number;
  label?: string;
  hasError?: boolean;
}

export const RobotAvatar: React.FC<RobotAvatarProps> = ({
  remainingPct,
  animation,
  size = 54,
  label = 'AI Agent',
  hasError = false,
}) => {
  const tier = hasError ? 'dead_offline' : getQuotaVisualState(remainingPct);
  const isOffline =
    hasError ||
    tier === 'dead_offline' ||
    animation === 'out_of_quota' ||
    animation === 'losing_connection';

  // Exact 5-tier quota color mapping
  let shellColor = '#FFD600';
  let strokeColor = '#FFF59D';
  let visorColor = '#090909';
  let eyeColor = '#FFD600';

  if (tier === 'light_yellow') {
    shellColor = '#FFF59D';
    strokeColor = '#FFD600';
    eyeColor = '#FFF59D';
  } else if (tier === 'critical_red') {
    shellColor = '#FF3030';
    strokeColor = '#FF7070';
    eyeColor = '#FF3030';
  } else if (tier === 'near_empty_dark') {
    shellColor = '#090909';
    strokeColor = '#FFFFFF';
    visorColor = '#000000';
    eyeColor = '#FFFFFF';
  } else if (tier === 'dead_offline') {
    shellColor = '#FF3030';
    strokeColor = '#FF6060';
    visorColor = '#140404';
    eyeColor = '#FF3030';
  }

  // Override eye expression by active backend animation state
  if (!isOffline) {
    if (animation === 'finishing' || animation === 'recovering') {
      eyeColor = '#35D96B';
    } else if (animation === 'detecting_error' || animation === 'disagreeing') {
      eyeColor = '#FF3030';
    } else if (animation === 'debating' || animation === 'checking_info') {
      eyeColor = '#FFF59D';
    }
  }

  const motionClass = isOffline
    ? animation === 'losing_connection'
      ? 'animate-robot-shake'
      : ''
    : animation === 'debating' || animation === 'disagreeing' || animation === 'detecting_error'
      ? 'animate-robot-shake'
      : animation === 'thinking' ||
          animation === 'coding' ||
          animation === 'writing' ||
          animation === 'communicating' ||
          animation === 'connecting_results'
        ? 'animate-robot-pulse'
        : 'animate-robot-float';

  const walking = !isOffline && ['receiving_task','sending_task','communicating','connecting_results','waiting'].includes(animation);
  const toolActive = !isOffline && ['coding','writing','checking_info','searching','thinking','reading','debating'].includes(animation);
  const renderEyes = () => {
    if (isOffline) {
      return (
        <g stroke={eyeColor} strokeWidth="2.6" strokeLinecap="round">
          <line x1="20" y1="26" x2="26" y2="32" />
          <line x1="26" y1="26" x2="20" y2="32" />
          <line x1="38" y1="26" x2="44" y2="32" />
          <line x1="44" y1="26" x2="38" y2="32" />
        </g>
      );
    }

    if (animation === 'finishing' || animation === 'correcting_answer' || animation === 'recovering') {
      // Happy arc eyes
      return (
        <g stroke={eyeColor} strokeWidth="2.6" strokeLinecap="round" fill="none">
          <path d="M19 30 C21 25, 25 25, 27 30" />
          <path d="M37 30 C39 25, 43 25, 45 30" />
        </g>
      );
    }

    if (animation === 'thinking' || animation === 'checking_info' || animation === 'searching') {
      // Scanning squinted eyes
      return (
        <g fill={eyeColor}>
          <rect x="19" y="27" width="8" height="4" rx="2" />
          <rect x="37" y="27" width="8" height="4" rx="2" />
        </g>
      );
    }

    if (animation === 'coding' || animation === 'writing' || animation === 'reading') {
      // Focused data-bar eyes
      return (
        <g fill={eyeColor}>
          <rect x="19" y="26" width="8" height="7" rx="2" />
          <rect x="37" y="26" width="8" height="7" rx="2" />
          <rect x="21" y="28" width="4" height="2" fill="#090909" />
          <rect x="39" y="28" width="4" height="2" fill="#090909" />
        </g>
      );
    }

    if (animation === 'disagreeing' || animation === 'detecting_error' || animation === 'debating') {
      // Angled alert eyes
      return (
        <g fill={eyeColor}>
          <polygon points="19,25 27,28 27,32 19,31" />
          <polygon points="45,25 37,28 37,32 45,31" />
        </g>
      );
    }

    if (animation === 'waiting') {
      // Calm half-closed eyes
      return (
        <g stroke={eyeColor} strokeWidth="2.4" strokeLinecap="round">
          <line x1="19" y1="29" x2="27" y2="29" />
          <line x1="37" y1="29" x2="45" y2="29" />
        </g>
      );
    }

    // Default / idle / communicating / receiving_task / sending_task
    return (
      <g fill={eyeColor}>
        <circle cx="23" cy="29" r="3.6" />
        <circle cx="41" cy="29" r="3.6" />
      </g>
    );
  };

  return (
    <div
      className={`relative inline-flex items-center justify-center shrink-0 ${motionClass} ${walking ? 'apiks-walk' : ''} ${toolActive ? 'apiks-tool' : ''}`}
      style={{ width: size, height: size }}
      aria-label={`${label} avatar (${isOffline ? 'offline' : animation})`}
    >
      <svg viewBox="-4 -2 72 70" width={size} height={size} fill="none">
        <g className="apiks-arm-l"><path d="M16 43 L9 49 L5 47" stroke={strokeColor} strokeWidth="2.8" strokeLinecap="round"/></g>
        <g className="apiks-arm-r"><path d="M48 43 L55 49 L59 46" stroke={strokeColor} strokeWidth="2.8" strokeLinecap="round"/>
          {toolActive && <g stroke={eyeColor} strokeWidth="2" strokeLinecap="round">
            {animation === 'checking_info' || animation === 'searching' ? <><circle cx="60" cy="39" r="5"/><path d="M57 43 L54 47"/></> :
            animation === 'coding' || animation === 'writing' ? <><rect x="51" y="34" width="13" height="9" rx="1" fill="#121212"/><path d="M54 37 L56 39 L54 41 M61 37 L59 39 L61 41"/></> :
            <><rect x="52" y="33" width="12" height="13" rx="2" fill="#121212"/><path d="M55 36 H61 M55 39 H61 M55 42 H59"/></>}
          </g>}
        </g>
        <g className="apiks-leg-l"><path d="M26 56 L23 62 H18" stroke={strokeColor} strokeWidth="3" strokeLinecap="round"/></g>
        <g className="apiks-leg-r"><path d="M38 56 L41 62 H46" stroke={strokeColor} strokeWidth="3" strokeLinecap="round"/></g>
        {/* Antenna */}
        <line x1="32" y1="5" x2="32" y2="12" stroke={strokeColor} strokeWidth="2.6" strokeLinecap="round" />
        <circle
          cx="32"
          cy="5"
          r="3"
          fill={isOffline ? '#FF3030' : animation === 'communicating' || animation === 'sending_task' ? '#35D96B' : shellColor}
        />

        {/* Side ear nodes */}
        <rect x="6" y="24" width="5" height="14" rx="2.5" fill={shellColor} stroke={strokeColor} strokeWidth="1.2" />
        <rect x="53" y="24" width="5" height="14" rx="2.5" fill={shellColor} stroke={strokeColor} strokeWidth="1.2" />

        {/* Robot head chassis */}
        <rect
          x="11"
          y="12"
          width="42"
          height="36"
          rx="12"
          fill={shellColor}
          stroke={strokeColor}
          strokeWidth="2"
        />

        {/* Dark visor screen */}
        <rect
          x="16"
          y="19"
          width="32"
          height="20"
          rx="7"
          fill={visorColor}
          stroke={tier === 'near_empty_dark' ? '#FFFFFF' : '#262626'}
          strokeWidth="1.2"
        />

        {/* Expressive eyes */}
        {renderEyes()}

        {/* Subtle chest / neck collar */}
        <path d="M22 50 H42 L45 58 H19 L22 50 Z" fill={shellColor} stroke={strokeColor} strokeWidth="1.5" />
        <rect x="27" y="53" width="10" height="2.4" rx="1.2" fill={visorColor} />
      </svg>
    </div>
  );
};
