// Must analyze CLEAN: nullable aliases keep their arguments, dynamic ones drop them (nullable.d.ts).
import 'package:dc/generics/nullable.dart';

void main() {
  final Maybe<num> none = accept(null);
  final Maybe<num> some = accept('x');
  final Pairs<String, int>? pairs = accepts<int>(1, (int x) {});
  final Slot<int> slot = Slot<int>(current: null, maybe: 'm');
  final int? current = slot.current;
  print([none, some, pairs, current]);
}
