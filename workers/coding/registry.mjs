const java = ['-XX:+UseSerialGC', '-XX:ActiveProcessorCount=1', '-XX:-UsePerfData', '-Djava.io.tmpdir=/tmp']
function language(name, file, compile, run, starter) {
  return {
    name,
    file,
    compile,
    run,
    starter,
    compileSeconds: 12,
    seconds: 4,
    memory: 512,
    output: 16384,
    enabled: false,
  }
}
export const languages = {
  c: language(
    'C · GCC 14',
    'main.c',
    ['gcc', '-std=c17', '-O2', '/main.c', '-lm', '-o', 'app'],
    ['./app'],
    '#include <stdio.h>\nint main(void) {\n    return 0;\n}',
  ),
  cpp: language(
    'C++ · G++ 14',
    'main.cpp',
    ['g++', '-std=c++20', '-O2', '/main.cpp', '-o', 'app'],
    ['./app'],
    '#include <iostream>\nint main() {\n    return 0;\n}',
  ),
  java: language(
    'Java · OpenJDK 21',
    'Main.java',
    [
      'javac',
      '-J-XX:TieredStopAtLevel=1',
      ...java.map((x) => '-J' + x),
      '-J-Xmx192m',
      '-proc:none',
      '-encoding',
      'UTF-8',
      '-d',
      '.',
      '/Main.java',
    ],
    ['java', ...java, '-Xmx128m', '-cp', '.', 'Main'],
    'import java.util.*;\npublic class Main {\n    public static void main(String[] args) {\n    }\n}',
  ),
  python: language(
    'Python · CPython 3.13',
    'main.py',
    ['python3', '-I', '-c', "import py_compile; py_compile.compile('/main.py','main.pyc',doraise=True)"],
    ['python3', '-I', '/main.py'],
    'import sys\ndata = sys.stdin.read().split()\n',
  ),
  javascript: language(
    'JavaScript · Node 22.22.0',
    'main.cjs',
    ['node', '--check', '/main.cjs'],
    ['node', '--max-old-space-size=128', '/main.cjs'],
    "const input = require('fs').readFileSync(0, 'utf8').trim()\n",
  ),
}
