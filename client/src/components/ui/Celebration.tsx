import type { CSSProperties } from 'react';
import { cn } from '../../lib/cn';

const GOLDEN_ANGLE = 2.4;
const COLORS = ['var(--tone-accent)', 'var(--tone-warning)', 'var(--tone-success)', 'var(--tone-info)'];

const pieceStyle = (index: number, colors: string[], spread: number) => {
  const distance = spread * (0.45 + (index % 5) * 0.14);
  return {
    '--x': `${Math.cos(index * GOLDEN_ANGLE) * distance}px`,
    '--y': `${Math.sin(index * GOLDEN_ANGLE) * distance * 0.7 + spread * 0.3}px`,
    '--turn': `${(index % 2 ? 1 : -1) * (180 + index * 24)}deg`,
    background: colors[index % colors.length],
    animationDelay: `${(index % 4) * 40}ms`,
  } as CSSProperties;
};

interface CelebrationProps {
  pieces?: number;
  spread?: number;
  colors?: string[];
  className?: string;
}

/** One burst of confetti over the nearest positioned parent. Give it a new key to play it again. */
export function Celebration({ pieces = 32, spread = 170, colors = COLORS, className }: CelebrationProps) {
  return (
    <div
      aria-hidden
      data-testid="celebration"
      className={cn('pointer-events-none absolute inset-0 overflow-hidden motion-reduce:hidden', className)}
    >
      {Array.from({ length: pieces }, (_, index) => (
        <span
          key={index}
          style={pieceStyle(index, colors, spread)}
          className="absolute top-1/3 left-1/2 h-2.5 w-1.5 animate-confetti rounded-[2px] opacity-0"
        />
      ))}
    </div>
  );
}
