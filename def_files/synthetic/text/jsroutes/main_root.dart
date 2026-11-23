// Calls every export route HD-27 reaches through js_util (HG-5 fix2): functions, variables, a class with
// constructors, statics, subclasses and a generic, an enum, an interface with a value companion and a
// namespace, each exported under a name that is not a JavaScript identifier. `probe.js` has a decoy at every
// misreading of a route. This is the program against the library generated under `--js-root Root`,
// where a class reached through js_util keeps no statics of its own (`D_s`); `main.dart` is the same
// against the bare library, where they stay members (`D.s`).
import 'package:dc/jsroutes_root/barrel.dart';
import 'package:dc/jsroutes_root/cross.dart';
import 'package:dc/jsroutes_root/probe.dart';

void main() {
  // Functions: the primary binding, the public names, a dotted public name, an optional argument, a list, a generic, void.
  print('f() = ${f()}');
  print('simple-alias = ${JS$simple_alias()}');
  print('other-alias (alias of an alias) = ${JS$other_alias()}');
  print('sum(1) = ${sum(1)}');
  print('sum(1, 2) = ${sum(1, 2)}');
  print('sum-alias(3) = ${JS$sum_alias(3)}');
  print('sum.dot(4, 5) = ${JS$sum_dot(4, 5)}');
  final List<String> list = items();
  final Object boxed = list;
  print('items() = ${list.join("|")} (List<String>: ${boxed is List<String>})');
  print('items-alias() = ${JS$items_alias().join("|")}');
  print('gen<String>("s") = ${gen<String>("s")}');
  print('gen-alias<num>(7) = ${JS$gen_alias<num>(7)}');
  note('first');
  JS$note_alias('second');

  // Variables: a const, a let, a list, and the public names' own bindings.
  print('c = $c');
  print('c-const = ${JS$c_const}');
  print('v = $v');
  v = 'set v';
  print('v after = $v');
  JS$v_let = 'set v-let';
  print('v-let after = ${JS$v_let}');
  print('vl = ${vl.join("|")}');
  vl = ['x', 'y'];
  print('vl after = ${vl.join("|")}');
  print('vl-list = ${JS$vl_list.join("|")}');

  // Classes: both constructors (the optional argument dropped when unset), instance members, statics.
  final d = D.overload2(1, 2);
  print('D(1, 2).made = ${d.made}');
  print('D(1).made = ${D.overload2(1).made}');
  print('D().made = ${D().made}');
  print('D.m = ${d.m()}');
  print('D.q-m = ${d.JS$q_m()}');
  print('D.x = ${d.x}');
  d.x = 9;
  print('D.x after = ${d.x}');
  print('D.s = ${D_s}');
  print('D.h-s = ${D_JS$h_s}');
  print('D.sm(3) = ${D_sm(3)}');
  D_s = 'set D.s';
  D_JS$h_s = 'set D.h-s';
  print('D.s after = ${D_s}');
  // The public names of the class are typedefs of it.
  final JS$d_alias viaAlias = D.overload2(5);
  final JS$d_other viaOther = D.overload2(6);
  print('typedefs = ${viaAlias.m()} ${viaOther.m()}');

  // Subclasses: of a class exported under such a name, itself under such a name and under an identifier.
  final sub = Sub.overload2(7);
  print('Sub.sub = ${sub.sub()} (inherits ${sub.m()})');
  final plain = Plain.overload2(8);
  print('Plain.plain = ${plain.plain()} (inherits ${plain.m()})');
  final D asBase = sub;
  print('Sub as D = ${asBase.m()}');
  // Subclasses in another library, of a class reached through js_util.
  final cross = Cross.overload2(10);
  print('Cross.cross = ${cross.cross()} (inherits ${cross.m()})');
  final cross2 = JS$cross_two.overload2(11);
  print('Cross2.cross2 = ${cross2.cross2()} (inherits ${cross2.sub()})');

  // A generic class, an enum, an interface with a value companion, a namespace.
  final box = Box<String>('boxed');
  print('Box.get = ${box.get()}');
  print('En.A = ${En_A}, En.B = ${En_B}, En.c-d = ${En_JS$c_d}');
  final ifc = Ifc(4);
  print('Ifc.n = ${ifc.n}, Ifc.make = ${Ifc_make()}');
  print('Ns.nsFn = ${nsFn()}');
  print('Ns.nsV = $nsV');
  final nsC = NsC();
  print('NsC.made = ${nsC.made}, NsC.m = ${nsC.m()}, NsC.s = ${NsC_s}');
  NsC_s = 'set NsC.s';
}
