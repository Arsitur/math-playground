import { describe, expect, it } from 'vitest';
import { changeLatex, closerText, digitsFor, factor, stretch } from '../../../src/lib/objects/maps/say';

describe('how a step was stretched', () => {
  it('is written so that one sees how far it is from where it goes', () => {
    expect(stretch(4.1, 4)).toEqual({ text: '4.1', goal: '4' });
    expect(stretch(4.001, 4)).toEqual({ text: '4.001', goal: '4' });
    expect(stretch(4.00001, 4)).toEqual({ text: '4.00001', goal: '4' });
    expect(stretch(-0.482512, -0.653643)).toEqual({ text: '−0.4825', goal: '−0.6536' });
  });

  it('does not say the same thing twice', () => {
    expect(stretch(3, 3)).toEqual({ text: '3', goal: null });
    // rounding is not a difference
    expect(stretch(4.00000003, 4)).toEqual({ text: '4', goal: null });
  });

  it('says when there is nothing to say', () => {
    expect(stretch(NaN, 4)).toEqual({ text: '—', goal: '4' });
    expect(stretch(1.5, NaN)).toEqual({ text: '1.5', goal: null });
  });

  it('never needs more than seven digits', () => {
    expect(digitsFor(4 + 1e-12, 4)).toBe(7);
    expect(digitsFor(5, 4)).toBe(4);
    expect(digitsFor(0, 0)).toBe(4);
  });
});

it('puts brackets around what is below zero in a product', () => {
  expect(factor('−0.5')).toBe('(−0.5)');
  expect(factor('4.1')).toBe('4.1');
});

it('names changes', () => {
  expect(changeLatex('h')).toBe('dh');
  expect(changeLatex('theta')).toBe('d\\theta');
  expect(changeLatex('h_2')).toBe('dh_{2}');
});

it('says how much closer it looks', () => {
  expect(closerText(5.83)).toBe('6 × closer');
  expect(closerText(58.3)).toBe('58 × closer');
  expect(closerText(1234)).toBe('1000 × closer');
});
