import { expect, test } from 'bun:test';
import { UNITS, eigSym3, faceEdge, fitFace, parseStepLengthUnit } from '../src/geom.ts';
import type { Face, Vec3 } from '../src/geom.ts';

function ribbonFace(ptsTop: readonly Vec3[], ptsBot: readonly Vec3[], closed: boolean): Face {
  const n = ptsTop.length;
  const segs = closed ? n : n - 1;
  const tri = new Float64Array(segs * 2 * 9);
  let o = 0;
  for (let i = 0; i < segs; i++) {
    const j = (i + 1) % n;
    const a = ptsBot[i]!, b = ptsBot[j]!, c = ptsTop[j]!, d = ptsTop[i]!;
    tri.set([...a, ...b, ...c, ...a, ...c, ...d], o);
    o += 18;
  }
  return { id: 0, mesh: 0, tri };
}

test('faceEdge: non-planar 3D saddle curve is rejected as a circle', () => {
  const r = 5, R = 10, N = 32;
  const top: Vec3[] = [], bot: Vec3[] = [];
  for (let i = 0; i < N; i++) {
    const t = (2 * Math.PI * i) / N;
    const x = r * Math.cos(t), y = r * Math.sin(t);
    top.push([x, y, Math.sqrt(R * R - y * y)]);
    bot.push([x, y, 0]);
  }
  const edge = faceEdge(ribbonFace(top, bot, true), top[0]!);
  expect(edge?.type).not.toBe('circle');
});

test('faceEdge: non-planar 3D helix is rejected as a circle', () => {
  const N = 24, r = 10;
  const top: Vec3[] = [], bot: Vec3[] = [];
  for (let i = 0; i < N; i++) {
    const t = (1.5 * Math.PI * i) / (N - 1);
    const x = r * Math.cos(t), y = r * Math.sin(t), z = (5 * t) / (2 * Math.PI);
    top.push([x, y, z]);
    bot.push([x, y, z - 2]);
  }
  const edge = faceEdge(ribbonFace(top, bot, false), top[Math.floor(N / 2)]!);
  expect(edge?.type).not.toBe('circle');
});

test('faceEdge: non-planar 3D wavy loop is rejected as a circle', () => {
  const N = 36, r = 10;
  const top: Vec3[] = [], bot: Vec3[] = [];
  for (let i = 0; i < N; i++) {
    const t = (2 * Math.PI * i) / N;
    top.push([r * Math.cos(t), r * Math.sin(t), 3 * Math.sin(2 * t)]);
    bot.push([r * Math.cos(t), r * Math.sin(t), -10]);
  }
  const edge = faceEdge(ribbonFace(top, bot, true), top[0]!);
  expect(edge?.type).not.toBe('circle');
});

test('parseStepLengthUnit: handles comments with semicolons, abbreviations, conversion factors, and rejects unknown SI prefixes', () => {
  expect(parseStepLengthUnit('#1=(LENGTH_UNIT() /* a;b */ NAMED_UNIT(*) SI_UNIT($,.METRE.));')).toBe(UNITS.m);
  expect(parseStepLengthUnit(`#1=(CONVERSION_BASED_UNIT('IN',#2) LENGTH_UNIT() NAMED_UNIT(#3));
#2=LENGTH_MEASURE_WITH_UNIT(LENGTH_MEASURE(25.4),#4);
#4=(LENGTH_UNIT() NAMED_UNIT(*) SI_UNIT(.MILLI.,.METRE.));
#5=(GEOMETRIC_REPRESENTATION_CONTEXT(3) GLOBAL_UNIT_ASSIGNED_CONTEXT((#1)) REPRESENTATION_CONTEXT('',''));`)).toBe(UNITS.in);
  expect(parseStepLengthUnit(`#1=(CONVERSION_BASED_UNIT('FT',#2) LENGTH_UNIT() NAMED_UNIT(#3));
#5=(GEOMETRIC_REPRESENTATION_CONTEXT(3) GLOBAL_UNIT_ASSIGNED_CONTEXT((#1)) REPRESENTATION_CONTEXT('',''));`)).toBe(UNITS.ft);
  expect(parseStepLengthUnit(`#1=(CONVERSION_BASED_UNIT('CUSTOM_UNIT',#2) LENGTH_UNIT() NAMED_UNIT(#3));
#2=LENGTH_MEASURE_WITH_UNIT(LENGTH_MEASURE(25.4),#4);
#4=(LENGTH_UNIT() NAMED_UNIT(*) SI_UNIT(.MILLI.,.METRE.));
#5=(GEOMETRIC_REPRESENTATION_CONTEXT(3) GLOBAL_UNIT_ASSIGNED_CONTEXT((#1)) REPRESENTATION_CONTEXT('',''));`)).toBe(UNITS.in);
  expect(parseStepLengthUnit(`#0=DESCRIPTION('keep /* open');\n#1=(LENGTH_UNIT() /* a;b */ NAMED_UNIT(*) SI_UNIT($,.METRE.));`)).toBe(UNITS.m);
  expect(() => parseStepLengthUnit(`#1=(LENGTH_UNIT() NAMED_UNIT(*) SI_UNIT(.MICRO.,.METRE.));
#5=(GEOMETRIC_REPRESENTATION_CONTEXT(3) GLOBAL_UNIT_ASSIGNED_CONTEXT((#1)) REPRESENTATION_CONTEXT('',''));`)).toThrow(/MICRO/i);
});

test('eigSym3: avoids overflow when theta exceeds 1e154', () => {
  const A: [[number, number, number], [number, number, number], [number, number, number]] = [
    [0, 1e10, 0],
    [1e10, 1e200, 0],
    [0, 0, 1],
  ];
  const { values, vectors } = eigSym3(A);
  expect(values.every(Number.isFinite)).toBe(true);
  // Smallest eigenvalue is ~ -1e-180 with eigenvector ~ [1, -1e-190, 0]; residual A*v0 - l0*v0 should be tiny (not 1e10!)
  const v0 = vectors[0];
  const r0 = A[0][0] * v0[0] + A[0][1] * v0[1] - values[0] * v0[0];
  const r1 = A[1][0] * v0[0] + A[1][1] * v0[1] - values[0] * v0[1];
  expect(Math.hypot(r0, r1)).toBeLessThan(1e-5);
});

test('fitFace: empty triangle array returns surface fallback without throwing', () => {
  const fit = fitFace({ id: 0, mesh: 0, tri: new Float64Array(0) });
  expect(fit).toEqual({ type: 'surface', point: [0, 0, 0], rms: null, size: 0 });
});

test('parseStepLengthUnit: handles escaped quotes, unterminated comments, POSITIVE_LENGTH_MEASURE, declaration-order fallback, and empty text', () => {
  expect(parseStepLengthUnit('')).toBe(UNITS.mm);
  expect(parseStepLengthUnit(`#0=DESC('it''s /* not a comment');\n#1=(LENGTH_UNIT() NAMED_UNIT(*) SI_UNIT(.CENTI.,.METRE.));`)).toBe(UNITS.cm);
  expect(parseStepLengthUnit(`#1=(LENGTH_UNIT() NAMED_UNIT(*) SI_UNIT(.CENTI.,.METRE.)); /* unterminated`)).toBe(UNITS.cm);
  expect(parseStepLengthUnit(`#1=(CONVERSION_BASED_UNIT('CUSTOM_FT',#2) LENGTH_UNIT() NAMED_UNIT(#3));
#2=LENGTH_MEASURE_WITH_UNIT(POSITIVE_LENGTH_MEASURE(0.3048),#4);
#4=(LENGTH_UNIT() NAMED_UNIT(*) SI_UNIT($,.METRE.));
#5=(GEOMETRIC_REPRESENTATION_CONTEXT(3) GLOBAL_UNIT_ASSIGNED_CONTEXT((#1)) REPRESENTATION_CONTEXT('',''));`)).toBe(UNITS.ft);
  expect(() => parseStepLengthUnit(`#1=(CONVERSION_BASED_UNIT('PARSEC',#2) LENGTH_UNIT() NAMED_UNIT(#3));
#2=LENGTH_MEASURE_WITH_UNIT(LENGTH_MEASURE(999999),#4);
#4=(LENGTH_UNIT() NAMED_UNIT(*) SI_UNIT($,.METRE.));`)).toThrow(/PARSEC/);
  expect(() => parseStepLengthUnit(`#1=(LENGTH_UNIT() NAMED_UNIT(*) SI_UNIT(.NANO.,.METRE.));`)).toThrow(/NANO/i);
});

test('fitFace: degenerate triangles, curved surface fallback, and tilted cylinder refinement', () => {
  const deg = fitFace({ id: 0, mesh: 0, tri: new Float64Array([1, 2, 3, 1, 2, 3, 4, 5, 6]) });
  expect(deg).toEqual({ type: 'surface', point: [1, 2, 3], rms: null, size: 0 });

  // Spherical cap is neither a plane nor a cylinder
  const sphereTris: number[] = [];
  const R = 10, nu = 8, nv = 8;
  const sp = (i: number, j: number): Vec3 => {
    const phi = (0.2 + 0.8 * (i / nu)) * (Math.PI / 2);
    const th = (0.8 * (j / nv)) * (Math.PI / 2);
    return [R * Math.sin(phi) * Math.cos(th), R * Math.sin(phi) * Math.sin(th), R * Math.cos(phi)];
  };
  for (let i = 0; i < nu; i++) {
    for (let j = 0; j < nv; j++) {
      const a = sp(i, j), b = sp(i + 1, j), c = sp(i + 1, j + 1), d = sp(i, j + 1);
      sphereTris.push(...a, ...b, ...c, ...a, ...c, ...d);
    }
  }
  const sphereFit = fitFace({ id: 1, mesh: 0, tri: new Float64Array(sphereTris) });
  expect(sphereFit.type).toBe('surface');
  expect(sphereFit.rms).toBeNull();

  // Tilted partial cylinder patch exercises normal covariance + axis refinement
  const cylTris: number[] = [];
  const rad = 4, segs = 16;
  const ax: Vec3 = [1 / Math.sqrt(3), 1 / Math.sqrt(3), 1 / Math.sqrt(3)];
  const u: Vec3 = [1 / Math.sqrt(2), -1 / Math.sqrt(2), 0];
  const v: Vec3 = [1 / Math.sqrt(6), 1 / Math.sqrt(6), -2 / Math.sqrt(6)];
  const cp = (h: number, k: number): Vec3 => {
    const th = (Math.PI * k) / segs;
    return [
      ax[0] * h + rad * (Math.cos(th) * u[0] + Math.sin(th) * v[0]),
      ax[1] * h + rad * (Math.cos(th) * u[1] + Math.sin(th) * v[1]),
      ax[2] * h + rad * (Math.cos(th) * u[2] + Math.sin(th) * v[2]),
    ];
  };
  for (let k = 0; k < segs; k++) {
    const a = cp(0, k), b = cp(0, k + 1), c = cp(10, k + 1), d = cp(10, k);
    cylTris.push(...a, ...b, ...c, ...a, ...c, ...d);
  }
  const cylFit = fitFace({ id: 2, mesh: 0, tri: new Float64Array(cylTris) });
  expect(cylFit.type).toBe('cylinder');
  if (cylFit.type === 'cylinder') {
    expect(Math.abs(cylFit.radius - rad)).toBeLessThan(1e-4);
    expect(Math.abs(cylFit.dir[0] * ax[0] + cylFit.dir[1] * ax[1] + cylFit.dir[2] * ax[2])).toBeGreaterThan(1 - 1e-6);
  }
});

test('faceEdge: closed polyhedron with no boundary returns null', () => {
  const a: Vec3 = [0, 0, 0], b: Vec3 = [1, 0, 0], c: Vec3 = [0, 1, 0], d: Vec3 = [0, 0, 1];
  const tri = new Float64Array([
    ...a, ...c, ...b,
    ...a, ...b, ...d,
    ...b, ...c, ...d,
    ...c, ...a, ...d,
  ]);
  expect(faceEdge({ id: 0, mesh: 0, tri }, [0.5, 0, 0])).toBeNull();
});
