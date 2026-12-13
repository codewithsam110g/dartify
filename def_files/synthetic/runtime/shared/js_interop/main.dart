// The dart:js_interop output of ../first.d.ts and ../second.d.ts (D-06): a JSDate made by
// one library is the type the other accepts, because the extension type lives once, in
// the shared support library, and each library re-exports it. Expected output:
// ../main.expected, unchanged.
import 'dart:js_interop';

import 'package:dc/js_interop/runtime_shared/first.dart' show stamp, stampOrNull, JSDate;
import 'package:dc/js_interop/runtime_shared/second.dart' show describe, later, pending;

void main() async {
  final JSDate made = stamp(1700000000123);
  print(describe(made));
  print(later(made, 1000).toISOString());
  print(stampOrNull(0)?.toDateTime(isUtc: true).toIso8601String());
  print(stampOrNull(-1));
  print((await pending().toDart).toISOString());
}
