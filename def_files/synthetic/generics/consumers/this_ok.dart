// Must analyze CLEAN: `this` in a generic owner (thisgeneric.d.ts).
import 'package:dc/generics/thisgeneric.dart';

void main() {
  final Gen<int> cloned = Gen<int>().clone();
  final Gen<String> inherited = Sub().clone();
  final Over over = Over().clone();
  final Mid<bool> mid = Mid<bool>().clone();
  final Gen<List<bool>> viaMid = mid.clone();
  final Gen<int> chained = cloned.chain(cloned).chain(Gen<int>());
  final Gen<int>? maybe = cloned.maybe();
  final Impl impl = Impl().me();
  final Fluent<String> asFluent = impl;
  final Fluent<num> restated = Restated().me();
  final Plain plain = Plain().me();
  print([cloned, inherited, over, viaMid, chained, maybe, asFluent, restated, plain]);
}
