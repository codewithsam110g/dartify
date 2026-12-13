// A JSDate made by one generated library is the very type another accepts: the
// class lives once, in the shared support library, and each library re-exports
// it with its conversion extension. Expected output: main.expected.
import 'package:dc/runtime_shared/first.dart' show stamp, stampOrNull, JSDate, JSDateToDateTime;
import 'package:dc/runtime_shared/second.dart' show describe, later, pending, PromiseToFuture;

void main() async {
  final JSDate made = stamp(1700000000123);
  print(describe(made));
  print(later(made, 1000).toISOString());
  print(stampOrNull(0)?.toDateTime(isUtc: true).toIso8601String());
  print(stampOrNull(-1));
  print((await pending().toFuture()).toISOString());
}
