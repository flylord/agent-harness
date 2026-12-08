import { describe, expect, it } from 'vitest';
import { isEffort, isModel } from './types.js';

describe('isModel', () => {
  it('accepts known models', () => {
    expect(isModel('opus')).toBe(true);
    expect(isModel('sonnet')).toBe(true);
    expect(isModel('haiku')).toBe(true);
  });
  it('rejects unknown values', () => {
    expect(isModel('fable')).toBe(false);
    expect(isModel(undefined)).toBe(false);
    expect(isModel(1)).toBe(false);
  });
});

describe('isEffort', () => {
  it('accepts known efforts', () => {
    expect(isEffort('xhigh')).toBe(true);
    expect(isEffort('low')).toBe(true);
  });
  it('rejects unknown values', () => {
    expect(isEffort('extreme')).toBe(false);
    expect(isEffort(null)).toBe(false);
  });
});
