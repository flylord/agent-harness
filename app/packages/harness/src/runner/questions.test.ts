import { describe, expect, it } from 'vitest';
import { parsePlan, parseQuestions, parseReview } from './prompt.js';

describe('parseQuestions', () => {
  it('returns the trimmed text of the last questions block', () => {
    expect(parseQuestions('a\n<questions>\n first \n</questions>\n<questions>\n second?\n</questions>')).toBe('second?');
  });

  it('returns null without a block or with an empty one', () => {
    expect(parseQuestions('Report: done.')).toBeNull();
    expect(parseQuestions('<questions>  \n </questions>')).toBeNull();
  });
});

describe('parsePlan', () => {
  it('returns the last plan block or null', () => {
    expect(parsePlan('x <plan>\n do it \n</plan>')).toBe('do it');
    expect(parsePlan('no plan')).toBeNull();
  });
});

describe('parseReview', () => {
  it('reads verdict and findings', () => {
    const r = parseReview('text\n<verdict>NOT READY</verdict>\n<must_fix>\nR1 bug\n</must_fix>\n<should_improve></should_improve>');
    expect(r).toEqual({ verdict: 'NOT READY', mustFix: 'R1 bug', shouldImprove: null });
  });

  it('tolerates markdown bold and case', () => {
    expect(parseReview('<verdict>**ready with minor improvements**</verdict>').verdict).toBe('READY WITH MINOR IMPROVEMENTS');
  });

  it('returns a null verdict for a missing or unknown value', () => {
    expect(parseReview('Verdict: READY').verdict).toBeNull();
    expect(parseReview('<verdict>MAYBE</verdict>').verdict).toBeNull();
  });
});
