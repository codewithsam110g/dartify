// Dart side of the HG-6 runtime probe. Expected output: main.expected.
import 'package:dc/names/members.dart';
import 'package:dc/names/params.dart';
import 'package:dc/names/heritage.dart' as heritage;
import 'package:dc/names/aliases.dart' as aliases;
import 'package:dc/names/anon.dart';
import 'package:dc/names/libname/one/index.dart';
import 'package:dc/names/libname/two/index.dart';

void main() {
  // CA-04: Object member names bind their JavaScript keys under JS$ names.
  final big = makeBig();
  print(big.JS$toString(16));
  print(big.JS$hashCode);
  print(big.JS$runtimeType);
  big.JS$noSuchMethod(5);
  final number = Num(255);
  print(number.JS$toString(2));
  print(number.JS$hashCode);
  print(Num_JS$runtimeType);
  print(Plain().toString(8));
  // PLN-012: a method named call, and a call signature beside one.
  print(makeCaller().JS$call(7));
  print(callable.call('x'));
  // CA-05: members named like their owner.
  print(makeItem().JS$Item);
  print(Node2().JS$Node2_2());
  print(Node2_JS$Node2);
  print(Mode_JS$Mode + Mode_JS$toString + Mode_JS$hashCode + Mode.Other);
  print(Level.JS$Level + Level.JS$hashCode);
  // PLN-008: one property per key.
  final keys = makeKeys();
  print('${keys.ab} ${keys.JS$1e3} ${keys.JS$a_b} ${keys.JS$a_b_2}');
  // DAR-005: parameter names after expansion.
  print(joined(Anon_joined_overload_0_param_0_pd$e1b22100(p: 1, d: 2), 3));
  print(rest(1, 2, 3));
  print(both(Anon_both_overload_0_param_0_ab$a79e096d(a: 1, b: 2), 5, 6));
  print(Holder("a", "b", "c").JS$call(Anon_Holder_method_0_call_param_0_xy$e14b7da0(x: 1, y: 2), 3));
  // DAR-006: the leaf accepts what its grandparent does.
  print(heritage.Leaf().f(1, 'abc'));
  print(heritage.Leaf().f());
  // PLN-005: a non-generic override of a generic method.
  print(heritage.Concrete().id<String>('v'));
  // DAR-007: the hoisted static and the free function of the same JavaScript name.
  print(heritage.Heir_foo());
  print(heritage.Heir_foo_2());
  // DAR-008: the renamed alias at every use site.
  print(aliases.pick(aliases.x));
  // CA-25: two literals, two types.
  print(makeA().x.p);
  print(makeA$().x.q);
  // Two libraries named `index`.
  print(one + two);
}
