// Reads, writes and calls every form HD-26 binds through js_util (HG-5 fix1): instance getters, setters and
// methods in the generated extensions; static getters, setters and methods and enum members as top-level
// accessors of the owner's JavaScript object. `probe.js` has a decoy at each nested or misread path; the
// bare world and the one under `--js-root Root` hold different values. `main_root.dart` is this file
// against the rooted library.
import 'package:dc/jsutil_root/probe.dart';

void main() {
  // Instance: a dotted key, a numeric key with a dot, a comma, the empty key, a readonly key, a method, a list.
  print('inst a.b = ${inst.JS$a_b}');
  print('inst r.o = ${inst.JS$r_o}');
  print('inst 1.5 = ${inst.JS$1_5}');
  print('inst c,d = ${inst.JS$c_d}');
  print('inst empty = ${inst.JS$binding}');
  print('inst m.n(7) = ${inst.JS$m_n(7)}');
  final List<String> items = inst.JS$list_x;
  // The array comes back as a real List<String>, not a List<dynamic>.
  final Object boxed = items;
  print('inst list.x = ${items.join("|")} (List<String>: ${boxed is List<String>})');
  print('inst plain = ${inst.plain}');
  inst.JS$a_b = 'set a.b';
  inst.JS$1_5 = 'set 1.5';
  inst.JS$c_d = 'set c,d';
  inst.JS$binding = 'set empty';
  inst.JS$list_x = ['x', 'y'];
  print('inst a.b after = ${inst.JS$a_b}');
  print('inst list.x after = ${inst.JS$list_x.join("|")}');
  print('Cls().i.j = ${Cls().JS$i_j}');

  // Statics: dotted, hyphenated, numeric, quoted, numeric with a dot, comma, method, accessor pair, plain.
  print('Cls a.b = ${Cls_JS$a_b}');
  print('Cls light-blue = ${Cls_JS$light_blue}');
  print('Cls 16 = ${Cls_JS$16}');
  print('Cls q"t = ${Cls_JS$q_t}');
  print('Cls 1.5 = ${Cls_JS$1_5}');
  print('Cls c,d = ${Cls_JS$c_d}');
  print('Cls m.n(3) = ${Cls_JS$m_n(3)}');
  print('Cls s-m(4) = ${Cls_JS$s_m(4)}');
  print('Cls g-h = ${Cls_JS$g_h}');
  print('Cls plain = ${Cls.plain}');
  Cls_JS$a_b = 'set S.a.b';
  Cls_JS$light_blue = 'set S.light-blue';
  Cls_JS$16 = 'set S.16';
  Cls_JS$q_t = 'set S.q"t';
  Cls_JS$1_5 = 'set S.1.5';
  Cls_JS$g_h = 'set S.g-h';
  print('Cls a.b after = ${Cls_JS$a_b}');
  print('Cls g-h after = ${Cls_JS$g_h}');

  // Enum members, read from the enum's object: a plain name, hyphenated, numeric, dotted, numeric with a dot, quoted, comma.
  print('Color Red = ${Color.Red}');
  print('Color light-blue = ${Color_JS$light_blue}');
  print('Color 16 = ${Color_JS$16}');
  print('Color a.b = ${Color_JS$a_b}');
  print('Color 1.5 = ${Color_JS$1_5}');
  print('Color q"t = ${Color_JS$q_t}');
  print('Color c,d = ${Color_JS$c_d}');
}
