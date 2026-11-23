// Must analyze CLEAN: the same API used the way the negative files do not.
// Without this a broken import would make every negative file "fail".
import 'package:dc/runtime/probe.dart';

void main() {
  final JSDate created = epoch(0);
  final DateTime converted = created.toDateTime(isUtc: true);
  final JSDate back = JSDate.fromDateTime(converted);
  print(dateInfo(back));
  assertString('x');
  final bool guard = isString('x');
  final Private fromFactory = makePrivate();
  final Derived derived = Derived();
  final Guarded asBase = derived;
  print([guard, fromFactory.x, asBase.n]);
}
