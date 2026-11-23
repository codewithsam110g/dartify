// Must analyze CLEAN: what inherited constructors and overrides accept (inherit.d.ts).
import 'package:dc/generics/inherit.dart';

void main() {
  final Child child = Child('a', 'b', 'c');
  final Mid<bool> mid = Mid<bool>([true]);
  final Leaf leaf = Leaf([1, 2.5]);
  final Other other = Other([3]);
  final Own own = Own(1);
  final OptKid optKid = OptKid(true, false);
  final Conc conc = Conc(7);
  final Over over = Over('x');
  final int mapped = over.map<int>((String s) => s.length);
  final Base<String, String> base = over;
  final String picked = base.pair<String>('a', 'b');
  print([child, mid, leaf, other, own, optKid, conc, mapped, picked]);
}
