// The keys probe (../main.dart) against the dart:js_interop output (`--target js_interop`). Expected output: ../main.expected.
import 'package:dc/js_interop/text_keys/probe.dart';

void main() {
  print('ab=${keys.JS$a_u0062}');
  print('q"t=${keys.JS$q_t}');
  print('A=${keys.JS$x41}');
  print('16=${keys.JS$0x10}');
  print('1000=${keys.JS$1e3}');
  print('nl\\nx=${keys.JS$nl_nx.replaceAll("\n", "<LF>")}');
  print('a-b=${keys.JS$a_b}');
  print('\$dollar=${keys.JS$$dollar}');
  print('plain=${keys.plain}');
  // A setter writes the same key.
  keys.JS$0x10 = 'set';
  print('16 after set=${keys.JS$0x10}');
}
