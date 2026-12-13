// Must analyze CLEAN: nullable aliases keep their arguments, dynamic ones drop them (nullable.d.ts).
import 'package:dc/generics/nullable.dart';

void main() {
  final Maybe<num> none = accept(null);
  final Maybe<num> some = accept('x');
  final Pairs<String, int>? pairs = accepts<int>(1, (int x) {});
  final Slot<int> slot = Slot<int>(current: null, maybe: 'm');
  final int? current = slot.current;
  // A nullable function alias takes null; the plain one does not.
  final Handler<int>? kept = on<int>(null, null, null, null, (int x) {}, null);
  on<String>((String s) {}, () {}, (String s, [num? a, num? b, num? c, num? d, num? e]) => s, <U>(U x) => x, (String x) {}, (String s) {});
  final Hooks hooks = Hooks(before: null, after: null, strict: null);
  final Done? after = hooks.after;
  print([none, some, pairs, current, kept, hooks, after]);
}
