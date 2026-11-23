// Dart side of the runtime interop probe. Expected output: main.expected.
import 'package:dc/runtime/probe.dart';

void main() async {
  print(join(",", "a", "b"));
  print(join("-"));
  print(overloaded_1("x"));
  print(overloaded_2(3));
  final counter = Counter(1);
  counter.increment_1();
  print(counter.value);
  counter.increment_2(5);
  print(counter.value);
  final stepped = Counter.overload2(10, 3);
  stepped.increment_1();
  print(stepped.value);
  print(Counter.create().value);
  print(counter.JS$_secret);
  final doubler = Doubler(21);
  print(doubler.double());
  final dict = makeDict();
  print(dict["a"]);
  dict["b"] = 7;
  print(dict["b"]);
  print(describe(Options(name: "n", size: 2)));
  print(describe(Options(name: "m")));
  print(await delay(4).toFuture());
  print(Color.Green);
  print(Config.version);
  print(Mode.A + Mode.B);

  // A JavaScript Date is a JSDate (HD-24): read from JavaScript, converted both ways.
  final created = epoch(1700000000123);
  print(created.getTime());
  print(created.toISOString());
  print(created.toDateTime(isUtc: true).toIso8601String());
  // The gate runs this program under TZ=Asia/Kolkata (UTC+5:30), so local time differs from UTC.
  print(created.toDateTime().isUtc);
  print(created.toDateTime().toIso8601String());
  print(created.toDateTime().millisecondsSinceEpoch);
  print(JSDate.fromDateTime(DateTime(2023, 11, 15, 3, 43, 20, 123)).toISOString());
  // What JavaScript itself sees: `instanceof Date`, and the time value.
  print(dateInfo(JSDate.fromDateTime(DateTime.utc(2030, 1, 2, 3, 4, 5, 6))));
  print(dateInfo(JSDate.fromDateTime(DateTime.fromMillisecondsSinceEpoch(1700000000123))));
  print(dateInfo(JSDate(86400000)));
  try {
    invalid().toDateTime();
    print('no error');
  } on StateError catch (error) {
    print('StateError: ${error.message}');
  }
  print(maybeDate(true)?.getTime());
  print(maybeDate(false));
  // A JavaScript array is a List<dynamic> to dart2js, so its elements are read one by one.
  for (final date in dates()) {
    print(date.toDateTime(isUtc: true).millisecondsSinceEpoch);
  }
  // The augmentation of Date: a getter, a setter and a method through js_util.
  print(created.shifted(1).toISOString());
  print(created.epochDays.floor());
  created.tag = 'marked';
  print(created.tag);

  // Assertions return normally or throw; the Dart return type is void (DAR-015).
  assertString('text');
  print('assertString returned');
  try {
    assertString(5);
    print('assertString did not throw');
  } catch (error) {
    print('assertString threw');
  }
  assertTruthy(1);
  try {
    assertTruthy(0);
    print('assertTruthy did not throw');
  } catch (error) {
    print('assertTruthy threw');
  }
  print(isString('text'));

  // Classes TypeScript cannot construct are reached through factories (CA-16).
  print(makePrivate().x);
  print(Private.instance().x);
  print(Derived().n);
  print(makeGuarded().n);
}
