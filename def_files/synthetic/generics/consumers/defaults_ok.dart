// Must analyze CLEAN: calls matching the defaults of defaults.d.ts.
import 'package:dc/generics/defaults.dart';

void main() {
  sameName<bool>(Pair<String, String>(a: 'a', b: 'b'));
  swapped<int, bool>(Pair<List<int>, List<int>>(a: [1], b: [2]));
  chained<String, num>(
    Chain<num, num, List<num>>(a: 1, b: 2, c: [3]),
    Chain<String, String, List<String>>(a: 'a', b: 'b', c: ['c']),
    Chain<String, num, List<num>>(a: 'a', b: 1, c: [2]),
  );
  outer<int>(WithOuter<String, JSDate>(t: 'x', u: JSDate(0)));
  wrapped<int>(Wrapped<bool, Pair<bool, bool>>(value: Pair<bool, bool>(a: true, b: false), t: true));
  raw(Pair<int, String>(a: 1, b: 'b'));
  final Sub sub = Sub(a: 'a', b: 'b');
  final Pair<String, String> asPair = sub;
  final Bounded<Pair<String, String>> bounded = Bounded<Pair<String, String>>(value: asPair);
  aliased<int>(Items<String, List<String>>(items: ['a'], first: 'b'));
  print([bounded]);
}
