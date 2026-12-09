import { describe, expect, it } from 'vitest';
import { parseQuestions } from './prompt.js';

describe('parseQuestions', () => {
  it('returns the trimmed text of the last questions block', () => {
    expect(parseQuestions('a\n<questions>\n first \n</questions>\n<questions>\n second?\n</questions>')).toBe('second?');
  });

  it('returns null without a block or with an empty one', () => {
    expect(parseQuestions('Report: done.')).toBeNull();
    expect(parseQuestions('<questions>  \n </questions>')).toBeNull();
  });
});
