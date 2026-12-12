// The HD-26 key probe against the dart:js_interop output (D-06): keys `@JS` cannot spell
// (a dot, a comma, the empty key) bind through dart:js_interop_unsafe, as getters, setters
// and methods with bodies; static keys `@JS` can spell (`light-blue`, `16`) stay external.
// The same reads, writes and calls as ../main_root.dart. Expected output: ../main_root.expected.
// This is main.dart against the library generated under `--js-root Root`.
import 'dart:js_interop';

import 'package:dc/js_interop/text_jsutil_root/probe.dart';

void main() {
  // Instance: a dotted key, a numeric key with a dot, a comma, the empty key, a readonly key, a method, a list.
  print('inst a.b = ${inst.JS$a_b}');
  print('inst r.o = ${inst.JS$r_o}');
  print('inst 1.5 = ${inst.JS$1_5}');
  print('inst c,d = ${inst.JS$c_d}');
  print('inst empty = ${inst.JS$binding}');
  print('inst m.n(7) = ${inst.JS$m_n(7)}');
  final List<String> items = inst.JS$list_x.toDart.map((item) => item.toDart).toList();
  final Object boxed = items;
  print('inst list.x = ${items.join("|")} (List<String>: ${boxed is List<String>})');
  print('inst plain = ${inst.plain}');
  inst.JS$a_b = 'set a.b';
  inst.JS$1_5 = 'set 1.5';
  inst.JS$c_d = 'set c,d';
  inst.JS$binding = 'set empty';
  inst.JS$list_x = ['x'.toJS, 'y'.toJS].toJS;
  print('inst a.b after = ${inst.JS$a_b}');
  print('inst list.x after = ${inst.JS$list_x.toDart.map((item) => item.toDart).join("|")}');
  print('Cls().i.j = ${Cls().JS$i_j}');

  // Statics: dotted, hyphenated, numeric, quoted, numeric with a dot, comma, method, accessor pair, plain.
  print('Cls a.b = ${Cls.JS$a_b}');
  print('Cls light-blue = ${Cls.JS$light_blue}');
  print('Cls 16 = ${Cls.JS$16}');
  print('Cls q"t = ${Cls.JS$q_t}');
  print('Cls 1.5 = ${Cls.JS$1_5}');
  print('Cls c,d = ${Cls.JS$c_d}');
  print('Cls m.n(3) = ${Cls.JS$m_n(3)}');
  print('Cls s-m(4) = ${Cls.JS$s_m(4)}');
  print('Cls g-h = ${Cls.JS$g_h}');
  print('Cls plain = ${Cls.plain}');
  Cls.JS$a_b = 'set S.a.b';
  Cls.JS$light_blue = 'set S.light-blue';
  Cls.JS$16 = 'set S.16';
  Cls.JS$q_t = 'set S.q"t';
  Cls.JS$1_5 = 'set S.1.5';
  Cls.JS$g_h = 'set S.g-h';
  print('Cls a.b after = ${Cls.JS$a_b}');
  print('Cls g-h after = ${Cls.JS$g_h}');

  // Enum members, read from the enum's object: a plain name, hyphenated, numeric, dotted, numeric with a dot, quoted, comma.
  print('Color Red = ${Color.Red}');
  print('Color light-blue = ${Color.JS$light_blue}');
  print('Color 16 = ${Color.JS$16}');
  print('Color a.b = ${Color.JS$a_b}');
  print('Color 1.5 = ${Color.JS$1_5}');
  print('Color q"t = ${Color.JS$q_t}');
  print('Color c,d = ${Color.JS$c_d}');
}
