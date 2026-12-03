const root = new URL('..', import.meta.url).pathname;
const failures: string[] = [];

function run(name: string, cmd: string[]): void {
  console.log('\n== ' + name);
  const r = Bun.spawnSync(cmd, { cwd: root, stdout: 'inherit', stderr: 'inherit' });
  if (r.exitCode !== 0) failures.push(name);
}

run('type check', ['bun', 'node_modules/typescript/bin/tsc', '--noEmit']);
run('dead code', ['bun', 'node_modules/knip/bin/knip.js']);
run('tests', ['bun', 'test']);
run('build', ['bun', 'run', 'build.ts']);

if (failures.length) {
  console.error('\ncheck failed: ' + [...new Set(failures)].join(', '));
  process.exit(1);
}
console.log('\ncheck passed');
