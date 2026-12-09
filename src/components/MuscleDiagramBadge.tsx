import React from 'react';
import { type MuscleGroup } from '../lib/ariseData';

interface MuscleDiagramBadgeProps {
  muscleGroup: MuscleGroup | string;
  size?: number;
  className?: string;
}

const MUSCLE_HIGHLIGHT_MAP: Record<string, string[]> = {
  Chest: ['chest'],
  Back: ['back', 'traps'],
  Shoulders: ['shoulders'],
  Biceps: ['biceps'],
  Triceps: ['triceps'],
  Legs: ['legs'],
  Abs: ['abs'],
  Forearms: ['forearms'],
  'Full Body': ['chest', 'shoulders', 'abs', 'legs'],
};

/**
 * Crisp Solo Leveling tactical anatomical silhouette highlighting the active target muscle group.
 */
export const MuscleDiagramBadge: React.FC<MuscleDiagramBadgeProps> = ({
  muscleGroup,
  size = 44,
  className = '',
}) => {
  const active = new Set(MUSCLE_HIGHLIGHT_MAP[muscleGroup] || ['chest']);
  const isBackView = muscleGroup === 'Back' || muscleGroup === 'Triceps';

  const fillFor = (part: string) => (active.has(part) ? '#38bdf8' : 'rgba(255,255,255,0.10)');
  const strokeFor = (part: string) => (active.has(part) ? '#7dd3fc' : 'rgba(255,255,255,0.18)');

  return (
    <div
      className={`inline-flex items-center justify-center rounded-xl bg-slate-950/90 border border-sky-500/20 p-1 shrink-0 ${className}`}
      title={`${muscleGroup} Focus (${isBackView ? 'Posterior' : 'Anterior'})`}
    >
      <svg
        width={size}
        height={size}
        viewBox="0 0 64 64"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-label={`${muscleGroup} muscle diagram`}
      >
        {/* Head */}
        <circle cx="32" cy="9" r="5" fill="rgba(255,255,255,0.14)" stroke="rgba(255,255,255,0.22)" strokeWidth="1" />

        {/* Traps / Upper Neck */}
        <path
          d="M27 15 L37 15 L40 19 L24 19 Z"
          fill={fillFor('traps')}
          stroke={strokeFor('traps')}
          strokeWidth="0.9"
        />

        {/* Shoulders (Deltoids) */}
        <ellipse cx="19" cy="21" rx="4.5" ry="3.8" fill={fillFor('shoulders')} stroke={strokeFor('shoulders')} strokeWidth="1" />
        <ellipse cx="45" cy="21" rx="4.5" ry="3.8" fill={fillFor('shoulders')} stroke={strokeFor('shoulders')} strokeWidth="1" />

        {/* Chest / Back Torso */}
        {isBackView ? (
          <path
            d="M22 19 L42 19 L39 33 L25 33 Z"
            fill={fillFor('back')}
            stroke={strokeFor('back')}
            strokeWidth="1"
          />
        ) : (
          <>
            <path
              d="M22 19 L31.5 19 L31.5 27 L23 27 Z"
              fill={fillFor('chest')}
              stroke={strokeFor('chest')}
              strokeWidth="1"
            />
            <path
              d="M32.5 19 L42 19 L41 27 L32.5 27 Z"
              fill={fillFor('chest')}
              stroke={strokeFor('chest')}
              strokeWidth="1"
            />
          </>
        )}

        {/* Abs / Core */}
        <rect
          x="26"
          y="28"
          width="12"
          height="11"
          rx="2.5"
          fill={isBackView ? 'rgba(255,255,255,0.08)' : fillFor('abs')}
          stroke={isBackView ? 'rgba(255,255,255,0.15)' : strokeFor('abs')}
          strokeWidth="1"
        />
        {!isBackView && (
          <>
            <line x1="32" y1="29" x2="32" y2="38" stroke="rgba(2,6,23,0.5)" strokeWidth="0.9" />
            <line x1="27" y1="32" x2="37" y2="32" stroke="rgba(2,6,23,0.5)" strokeWidth="0.9" />
            <line x1="27" y1="35.5" x2="37" y2="35.5" stroke="rgba(2,6,23,0.5)" strokeWidth="0.9" />
          </>
        )}

        {/* Upper Arms (Biceps / Triceps) */}
        <rect
          x="14"
          y="24"
          width="4.2"
          height="9"
          rx="2"
          fill={isBackView ? fillFor('triceps') : fillFor('biceps')}
          stroke={isBackView ? strokeFor('triceps') : strokeFor('biceps')}
          strokeWidth="0.9"
        />
        <rect
          x="45.8"
          y="24"
          width="4.2"
          height="9"
          rx="2"
          fill={isBackView ? fillFor('triceps') : fillFor('biceps')}
          stroke={isBackView ? strokeFor('triceps') : strokeFor('biceps')}
          strokeWidth="0.9"
        />

        {/* Forearms */}
        <rect
          x="12.5"
          y="33.5"
          width="3.6"
          height="9"
          rx="1.8"
          fill={fillFor('forearms')}
          stroke={strokeFor('forearms')}
          strokeWidth="0.9"
        />
        <rect
          x="47.9"
          y="33.5"
          width="3.6"
          height="9"
          rx="1.8"
          fill={fillFor('forearms')}
          stroke={strokeFor('forearms')}
          strokeWidth="0.9"
        />

        {/* Legs (Quads / Hamstrings / Calves) */}
        <rect
          x="23.5"
          y="40.5"
          width="7.2"
          height="18"
          rx="3"
          fill={fillFor('legs')}
          stroke={strokeFor('legs')}
          strokeWidth="1"
        />
        <rect
          x="33.3"
          y="40.5"
          width="7.2"
          height="18"
          rx="3"
          fill={fillFor('legs')}
          stroke={strokeFor('legs')}
          strokeWidth="1"
        />
      </svg>
    </div>
  );
};
