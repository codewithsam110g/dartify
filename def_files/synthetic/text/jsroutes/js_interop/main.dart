// The HD-27 export-route probe against the dart:js_interop output (D-06), the bare library.
// `@JS` spells a route whose segments hold no dot or comma (`Root.d-other`), so
// classes keep their statics as members in both worlds (`D.s`); only the dotted public
// name `sum.dot` binds through dart:js_interop_unsafe. The same calls as ../main.dart.
// Expected output: main.expected (../main.expected, except that the list is converted to a List<String>).
import 'dart:js_interop';

import 'package:dc/js_interop/text_jsroutes/barrel.dart';
import 'package:dc/js_interop/text_jsroutes/cross.dart';
import 'package:dc/js_interop/text_jsroutes/probe.dart';

void main() {
  // Functions: the primary binding, the public names, a dotted public name, an optional argument, a list, a generic, void.
  print('f() = ${f()}');
  print('simple-alias = ${JS$simple_alias()}');
  print('other-alias (alias of an alias) = ${JS$other_alias()}');
  print('sum(1) = ${sum(1)}');
  print('sum(1, 2) = ${sum(1, 2)}');
  print('sum-alias(3) = ${JS$sum_alias(3)}');
  print('sum.dot(4, 5) = ${JS$sum_dot(4, 5)}');
  final List<String> list = items().toDart.map((item) => item.toDart).toList();
  final Object boxed = list;
  print('items() = ${list.join("|")} (List<String>: ${boxed is List<String>})');
  print('items-alias() = ${JS$items_alias().toDart.map((item) => item.toDart).join("|")}');
  print('gen<String>("s") = ${gen<JSString>("s".toJS).toDart}');
  print('gen-alias<num>(7) = ${JS$gen_alias<JSNumber>(7.toJS).toDartInt}');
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
  print('vl = ${vl.toDart.map((item) => item.toDart).join("|")}');
  vl = ['x'.toJS, 'y'.toJS].toJS;
  print('vl after = ${vl.toDart.map((item) => item.toDart).join("|")}');
  print('vl-list = ${JS$vl_list.toDart.map((item) => item.toDart).join("|")}');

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
  print('D.s = ${D.s}');
  print('D.h-s = ${D.JS$h_s}');
  print('D.sm(3) = ${D.sm(3)}');
  D.s = 'set D.s';
  D.JS$h_s = 'set D.h-s';
  print('D.s after = ${D.s}');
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
  final box = Box<JSString>('boxed'.toJS);
  print('Box.get = ${box.get().toDart}');
  print('En.A = ${En.A}, En.B = ${En.B}, En.c-d = ${En.JS$c_d}');
  final ifc = Ifc(4);
  print('Ifc.n = ${ifc.n}, Ifc.make = ${Ifc.make()}');
  print('Ns.nsFn = ${nsFn()}');
  print('Ns.nsV = $nsV');
  final nsC = NsC();
  print('NsC.made = ${nsC.made}, NsC.m = ${nsC.m()}, NsC.s = ${NsC.s}');
  NsC.s = 'set NsC.s';
}
