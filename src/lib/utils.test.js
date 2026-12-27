import { describe, it, expect } from 'vitest';

// utils.js reads window at module load. Vitest runs in Node by default.
if (typeof globalThis.window === 'undefined') {
  globalThis.window = { self: {}, top: {} };
}

const { cn } = await import('./utils.js');

describe('cn() Pair 2 ui-* merge', () => {
  it('keeps text color when a ui font-size follows it', () => {
    const merged = cn('text-primary-foreground', 'text-ui-label');
    expect(merged.split(/\s+/)).toEqual(
      expect.arrayContaining(['text-primary-foreground', 'text-ui-label']),
    );
    expect(merged.split(/\s+/)).toHaveLength(2);
  });

  it('still merges two ui font sizes', () => {
    expect(cn('text-ui-body', 'text-ui-label')).toBe('text-ui-label');
  });

  it('merges ui font sizes with Tailwind font sizes', () => {
    expect(cn('text-xs', 'text-ui-label')).toBe('text-ui-label');
    expect(cn('text-ui-label', 'text-base')).toBe('text-base');
  });

  it('lets rounded-full override a ui radius', () => {
    expect(cn('rounded-ui-md', 'rounded-full')).toBe('rounded-full');
  });

  it('lets shadow-none override a ui shadow', () => {
    expect(cn('shadow-ui-card', 'shadow-none')).toBe('shadow-none');
  });
});
