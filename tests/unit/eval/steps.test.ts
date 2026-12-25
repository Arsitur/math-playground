import { describe, expect, test } from 'vitest';
import { answerTo } from './answers';

/** Equations with small steps in them. A step is a number, so most of them only hold when it shrinks. */

const r = String.raw;

describe('with values', () => {
  test.each([
    [r`f(x)=x^2@g(x)=\sin x@x=1@dx=0.01@d(fg)`, r`0.02238218 = \left(x+dx\right)^{2}\sin\left(x+dx\right)-x^{2}\sin\left(x\right)`],
    [r`f(x)=x^2@g(x)=\sin x@x=1@dx=0.01@d(fg)=f\,dg+g\,df`, 'off by 0.000108, which shrinks faster than dx'],
    [r`f(x)=x^2@g(x)=\sin x@x=1@dx=0.01@d(fg)=f\,dg+g\,df+df\,dg`, 'true'],
    [r`f(x)=x^2@x=1@dx=0.01@df=f'dx`, 'off by 0.0001, which shrinks faster than dx'],
    [r`f(x)=x^2@x=1@dx=0.01@f(x+dx)=f+f'dx`, 'off by 0.0001, and equal as dx → 0'],
    [r`f(x)=x^2@x=1@dx=0.01@\frac{df}{dx}=f'`, 'equal as dx → 0'],
    [r`f(x)=x^2@x=1@dx=0.01@\frac{f(x+dx)-f}{dx}=f'`, 'equal as dx → 0'],
    [r`f(x)=x^2@x=1@dx=0.01@df=3x\,dx`, 'false: 0.0201 and 0.03, off by 0.0099']
  ])('%s', (lines, answer) => {
    expect(answerTo(lines)).toBe(answer);
  });
});

describe('while x runs', () => {
  test.each([
    [r`f(x)=x^2@x=0\to1@dx=0.01@\sum f\,dx`, '0.32835'],
    [r`f(x)=x^2@x=0\to1@dx=0.01@\sum f'dx`, '0.99'],
    [r`f(x)=x^2@x=0\to1@dx=0.01@\sum df`, '1'],
    [r`f(x)=x^2@x=0\to1@dx=0.01@df=f'dx`, 'off by up to 0.0001, which shrinks faster than dx'],
    [r`f(x)=x^2@x=0\to1@dx=0.01@\frac{df}{dx}=f'`, 'off by up to 0.01, and equal as dx → 0'],
    [r`f(x)=x^2@x=0\to1@dx=0.01@\frac{df}{dx}=3x`, 'true for 1 of 100: with x = 0 it is 0.01 and 0']
  ])('%s', (lines, answer) => {
    expect(answerTo(lines)).toBe(answer);
  });
});

describe('without values', () => {
  test.each([
    [r`d(uv)=u\,dv+v\,du`, 'true, ignoring what shrinks faster than du, dv'],
    [r`d(uv)=u\,dv+v\,du+du\,dv`, 'true for all … values tried'],
    [r`d(uv)=du\,dv`, 'not always: with u = 1, v = 1, du = 1, dv = 1 it is 3 and 1'],
    [r`d(f+g)=df+dg`, 'true for all … values tried'],
    [r`d(f^2)=2f\,df`, 'true, ignoring what shrinks faster than df'],
    [r`d(x^2)=2x\,dx`, 'true, ignoring what shrinks faster than dx'],
    [r`d(x^2)=dx^2`, 'not always: with x = 1, dx = 1 it is 3 and 1'],
    [r`(x+dx)^2=x^2`, 'equal as dx → 0'],
    [r`(x+dx)^2=x^2+2x\,dx`, 'true, ignoring what shrinks faster than dx'],
    [r`dx^2=0`, 'true, ignoring what shrinks faster than dx'],
    [r`f=x^2@df=2x\,dx+dx^2`, 'true for all … values tried'],
    [r`A=\pi r^2@dA=2\pi r\,dr`, 'true, ignoring what shrinks faster than dr'],
    [r`A=\pi r^2@dA=\pi r\,dr`, 'not always: with r = 1, dr = 1 it is 9.424778 and 3.141593'],
    [r`V=xyz@dV=yz\,dx+xz\,dy+xy\,dz`, 'true, ignoring what shrinks faster than dx, dy, dz'],
    [r`A=ab@dA=a\,db+b\,da`, 'true, ignoring what shrinks faster than da, db'],
    [r`E=mc^2@dE=c^2dm`, 'true for all … values tried, with c held still'],
    [r`y=ax^3+bx^2+cx+d@dy=(3ax^2+2bx+c)dx`, 'true, ignoring what shrinks faster than dx'],
    [r`a(x+dx)^2+b(x+dx)+c-(ax^2+bx+c)=(2ax+b)dx`, 'true, ignoring what shrinks faster than dx']
  ])('%s', (lines, answer) => {
    // how many there is time for depends on the computer
    expect(answerTo(lines).replace(/for all \d+ values/, 'for all … values')).toBe(answer);
  });
});

describe('names called d', () => {
  test.each([
    [r`d(x,y)=|x-y|@d(2,5)`, '3'],
    [r`d(t)=5t@d(3)`, '15'],
    [r`s=d+vt@d=5@v=2@t=3@s`, '11']
  ])('%s', (lines, answer) => {
    expect(answerTo(lines)).toBe(answer);
  });
});
