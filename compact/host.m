// Darwin ABI for the Blood scheduler. Borrow references until the current
// autorelease pool drains. Arrays and dictionaries retain their members.
#import <Foundation/Foundation.h>
#include <stdbool.h>
#include <sys/file.h>
#include <sys/stat.h>
#include <sys/wait.h>
#include <spawn.h>
#include <signal.h>
#include <fcntl.h>
#include <unistd.h>
#include <mach-o/dyld.h>
#include <curl/curl.h>
#include "templates.h"

typedef NSString *Text;
typedef NSMutableDictionary *Map;
typedef NSMutableArray *List;
typedef const char *Key;
typedef int64_t Num;
#define UTF(s) [(s) UTF8String]
#define S(s) [NSString stringWithUTF8String:(s)]
#define F(...) [NSString stringWithFormat:__VA_ARGS__]

static volatile sig_atomic_t wake;
static void notify(int sig) {
    if (!wake || sig != SIGHUP)
        wake = sig;
}
id period_pool(void) { return [NSAutoreleasePool new]; }
void period_drain(id pool) { [pool drain]; }
id period_init(void) {
    signal(SIGPIPE, SIG_IGN);
    signal(SIGTERM, notify);
    signal(SIGINT, notify);
    signal(SIGHUP, notify);
    return NSProcessInfo.processInfo.arguments;
}
Num period_signal(void) {
    Num n = wake;
    if (n == SIGHUP) {
        wake = 0;
        [NSTimeZone resetSystemTimeZone];
    }
    return n;
}
void period_sleep(Num ms) { usleep(ms * 1000); }
Num period_now(void) { return clock_gettime_nsec_np(CLOCK_REALTIME) / 1000000; }
Num period_ticks(void) { return clock_gettime_nsec_np(CLOCK_MONOTONIC) / 1000000; }
Num period_pid(void) { return getpid(); }
Text period_arg_home(void) {
    const char *home = getenv("HOME");
    return home ? S(home) : NSHomeDirectory();
}
Text period_executable(void) {
    char path[PATH_MAX];
    uint32_t n = sizeof path;
    char absolute[PATH_MAX];
    return !_NSGetExecutablePath(path, &n) && realpath(path, absolute) ? S(absolute) : nil;
}
static bool send_all(int fd, const void *p, size_t len) {
    while (len) {
        ssize_t n = write(fd, p, len);
        if (n < 0 && errno == EINTR)
            continue;
        if (n <= 0)
            return false;
        p += n;
        len -= n;
    }
    return true;
}
void period_write(Text s, Num fd, Num newline) {
    NSData *d = [s dataUsingEncoding:NSUTF8StringEncoding];
    send_all(fd, d.bytes, d.length);
    if (newline)
        send_all(fd, "\n", 1);
}
void period_help(void) { fputs(help_text, stdout); }
Text period_unit(Key kind, Text exe, Text home) {
    if (!strcmp(kind, "launchd"))
        return F(S(launchd_text), exe, home, home);
    return F(S(systemd_text), exe, home);
}
Text period_format(Key f, id a, id b, id c, id d) { return F(S(f), a, b, c, d); }
Text period_s(Key s) { return S(s); }
bool period_eq(Text a, Key b) { return [a isEqual:S(b)]; }
bool period_same(id a, id b) { return [a isEqual:b]; }
bool period_matches(Text s, Key pattern) {
    if (!s)
        return false;
    NSRange r = [s rangeOfString:S(pattern) options:NSRegularExpressionSearch | NSAnchoredSearch];
    return r.location == 0 && r.length == s.length;
}
Text period_trim(Text s) {
    return [s stringByTrimmingCharactersInSet:NSCharacterSet.whitespaceAndNewlineCharacterSet];
}
Text period_lower(Text s) { return s.lowercaseString; }
id period_split(Text s, Key sep) { return [s componentsSeparatedByString:S(sep)]; }
Text period_join(List a, Key sep) { return [a componentsJoinedByString:S(sep)]; }
Text period_slice(Text s, Num start, Num end) {
    if (end < 0)
        end = s.length;
    if (start < 0 || end < start || end > s.length)
        return nil;
    return [s substringWithRange:NSMakeRange(start, end - start)];
}
Text period_replace(Text s, Key a, Key b) {
    return [s stringByReplacingOccurrencesOfString:S(a) withString:S(b)];
}
Num period_find(Text s, Key sub) {
    NSUInteger i = [s rangeOfString:S(sub)].location;
    return !s || i == NSNotFound ? -1 : (Num)i;
}
Num period_length(Text s) { return s.length; }
Num period_size(Text s) { return [s lengthOfBytesUsingEncoding:NSUTF8StringEncoding]; }
Num period_integer(id a) {
    if ([a isKindOfClass:NSNumber.class])
        return [a longLongValue];
    if (![a length] || strspn(UTF(a), "0123456789") != [a length])
        return -1;
    return [a longLongValue];
}
id period_num(Num n) { return @(n); }
id period_flag(bool b) { return b ? @YES : @NO; }
bool period_yes(id a) { return [a isEqual:@YES]; }
Num period_kind(id o) {
    if ([o isKindOfClass:NSMutableDictionary.class])
        return 1;
    if ([o isKindOfClass:NSMutableArray.class])
        return 2;
    if ([o isKindOfClass:NSString.class])
        return [o rangeOfString:@"\0"].length ? -1 : 3;
    if ([o isKindOfClass:NSNumber.class]) {
        if (CFGetTypeID((CFTypeRef)o) == CFBooleanGetTypeID())
            return 5;
        return CFNumberIsFloatType((CFNumberRef)o) ? -1 : 4;
    }
    return o ? -1 : 0;
}
id period_null_value(void) { return NSNull.null; }
List period_arr(void) { return [NSMutableArray array]; }
Map period_map(void) { return [NSMutableDictionary dictionary]; }
id period_keys(Map a) { return a.allKeys; }
id period_get(Map a, Key k) { return a[S(k)]; }
void period_put(Map a, Key k, id v) { a[S(k)] = v; }
id period_at(List a, Num i) { return i >= 0 && i < a.count ? a[i] : nil; }
Num period_count(id a) { return [a count]; }
void period_add(List a, id v) {
    if (v)
        [a addObject:v];
}
void period_remove(List a, Num i) { [a removeObjectAtIndex:i]; }
id period_lookup(Map a, id k) { return a[k]; }
void period_set(Map a, id k, id v) { a[k] = v; }
void period_merge(Map a, Map b) {
    if (b)
        [a addEntriesFromDictionary:b];
}
id period_clone(id a) { return [[a mutableCopy] autorelease]; }

id period_decode(Text s) {
    NSData *d = [s dataUsingEncoding:NSUTF8StringEncoding];
    return d ? [NSJSONSerialization JSONObjectWithData:d
                                               options:NSJSONReadingMutableContainers
                                                 error:NULL]
             : nil;
}
static Text as_text(NSData *d) {
    return d ? [[[NSString alloc] initWithData:d encoding:NSUTF8StringEncoding] autorelease] : nil;
}
static Text json(id v) {
    return as_text([NSJSONSerialization
        dataWithJSONObject:v
                   options:NSJSONWritingFragmentsAllowed | NSJSONWritingWithoutEscapingSlashes
                     error:NULL]);
}
// Preserve the portable file layout and stable field ordering.
static void encode(NSMutableString *s, id v, Text indent, NSArray *order) {
    bool map = [v isKindOfClass:NSDictionary.class];
    if (!map && ![v isKindOfClass:NSArray.class]) {
        [s appendString:json(v)];
        return;
    }
    [s appendString:map ? @"{" : @"["];
    Text pad = indent ? [indent stringByAppendingString:@"  "] : nil;
    NSArray *keys = map ? [[v allKeys] sortedArrayUsingComparator:^NSComparisonResult(id a, id b) {
        NSUInteger i = [order indexOfObject:a], j = [order indexOfObject:b];
        return i == j ? [a compare:b] : i < j ? NSOrderedAscending : NSOrderedDescending;
    }]
                        : v;
    bool first = true;
    for (id k in keys) {
        if (!first)
            [s appendString:@","];
        first = false;
        if (pad)
            [s appendString:pad];
        if (map)
            [s appendFormat:@"%@%@", json(k), pad ? @": " : @":"];
        encode(s, map ? v[k] : k, pad, order);
    }
    if (!first && indent)
        [s appendString:indent];
    [s appendString:map ? @"}" : @"]"];
}
Text period_json(id v, bool pretty) {
    NSMutableString *s = [NSMutableString string];
    encode(s, v, pretty ? @"\n" : nil,
           [@"version name schedule command cwd tz paused timeout retries env running pid trigger "
            @"started home jobs enabled next last duration_ms attempt status code output truncated"
               componentsSeparatedByString:@" "]);
    return s;
}
Text period_dir(Text path) {
    if (!path.length)
        return nil;
    char absolute[PATH_MAX];
    struct stat st;
    return realpath(UTF(path), absolute) && !stat(absolute, &st) && S_ISDIR(st.st_mode) ? S(absolute)
                                                                                        : nil;
}
Text period_home(void) {
    const char *home = getenv("PERIOD_HOME");
    Text path = home ? S(home) : [period_arg_home() stringByAppendingPathComponent:@".period"];
    if (!path.length)
        return nil;
    if (![NSFileManager.defaultManager createDirectoryAtPath:path
                                 withIntermediateDirectories:YES
                                                  attributes:@{
                                                      NSFilePosixPermissions : @0700
                                                  }
                                                       error:NULL])
        return nil;
    path = period_dir(path);
    struct stat st;
    if (!path || [path isEqual:@"/"] || stat(UTF(path), &st) || (st.st_mode & 022) ||
        st.st_uid != geteuid())
        return nil;
    return path;
}
Text period_path(Text a, Text b) { return [a stringByAppendingPathComponent:b]; }
Text period_revision(Text path) {
    struct stat s;
    if (lstat(UTF(path), &s))
        return errno == ENOENT ? @"missing" : @"error";
    return F(@"%llu-%ld-%ld-%lld", s.st_ino, s.st_ctimespec.tv_sec, s.st_ctimespec.tv_nsec, s.st_size);
}
Num period_mode(Text path) {
    struct stat s;
    if (lstat(UTF(path), &s))
        return errno == ENOENT ? -1 : -2;
    return S_ISREG(s.st_mode) ? (s.st_mode & 0777) : -2;
}
Text period_read(Text path, Num limit) {
    int fd = path ? open(UTF(path), O_RDONLY | O_CLOEXEC | O_NOFOLLOW | O_NONBLOCK) : 0;
    if (fd < 0)
        return nil;
    struct stat s;
    NSMutableData *d = [NSMutableData data];
    if (path && (fstat(fd, &s) || !S_ISREG(s.st_mode) || s.st_size > limit))
        d = nil;
    char buf[16384];
    while (d) {
        ssize_t n = read(fd, buf, sizeof buf);
        if (!n)
            break;
        if (n < 0 && errno == EINTR)
            continue;
        if (n < 0 || d.length + n > limit) {
            d = nil;
            break;
        }
        [d appendBytes:buf length:n];
    }
    if (path)
        close(fd);
    return as_text(d);
}
bool period_save(Text path, Text text, bool durable) {
    char tmp[PATH_MAX];
    if (snprintf(tmp, sizeof tmp, "%s.XXXXXX", UTF(path)) >= sizeof tmp)
        return false;
    int fd = mkstemp(tmp);
    if (fd < 0)
        return false;
    NSData *d = [text dataUsingEncoding:NSUTF8StringEncoding];
    bool ok = d && send_all(fd, d.bytes, d.length) && (!durable || !fsync(fd));
    if (close(fd) || !ok || rename(tmp, UTF(path))) {
        unlink(tmp);
        return false;
    }
    if (durable) {
        fd = open(UTF(path.stringByDeletingLastPathComponent), O_RDONLY | O_DIRECTORY);
        if (fd >= 0) {
            fsync(fd);
            close(fd);
        }
    }
    return true;
}
void period_delete(Text path) { unlink(UTF(path)); }
Num period_lock(Text path, bool wait) {
    int fd = open(UTF(path), O_CLOEXEC | O_RDWR | O_CREAT | O_NOFOLLOW | O_NONBLOCK, 0600);
    if (fd < 0)
        return -2;
    struct stat st;
    if (fstat(fd, &st) || !S_ISREG(st.st_mode)) {
        close(fd);
        return -2;
    }
    if (!flock(fd, LOCK_EX | (wait ? 0 : LOCK_NB)))
        return fd;
    int result = errno == EWOULDBLOCK ? -1 : -2;
    close(fd);
    return result;
}
void period_unlock(Num fd) {
    if (fd >= 0)
        close((int)fd);
}
bool period_ticket(Num fd, Text value) {
    return !ftruncate(fd, 0) && send_all(fd, UTF(value), period_size(value));
}

id period_zone(Text name) {
    if ([name isEqual:@"local"])
        return @[ NSTimeZone.systemTimeZone, name ];
    if (name.length > 255 || !period_matches(name, "[a-zA-Z0-9+_-]+(?:/[a-zA-Z0-9+_-]+)*"))
        return nil;
    Text file = [@"/usr/share/zoneinfo" stringByAppendingPathComponent:name];
    struct stat st;
    if (stat(UTF(file), &st) || !S_ISREG(st.st_mode))
        return nil;
    // Preserve the requested identifier when Foundation aliases UTC to GMT.
    NSTimeZone *zone = [NSTimeZone timeZoneWithName:name]
                         ?: [NSTimeZone timeZoneWithName:name data:[NSData dataWithContentsOfFile:file]];
    return zone ? @[ zone, name ] : nil;
}
static struct tm civil(NSTimeZone *zone, Num seconds) {
    time_t t = seconds + (zone ? CFTimeZoneGetSecondsFromGMT((CFTimeZoneRef)zone,
                                                             seconds - kCFAbsoluteTimeIntervalSince1970)
                               : 0);
    struct tm out;
    gmtime_r(&t, &out);
    return out;
}
Num period_parts(NSArray *zone, Num seconds) {
    struct tm t = civil(zone[0], seconds);
    return ((((t.tm_mon + 1) * 32 + t.tm_mday) * 8 + t.tm_wday) * 24 + t.tm_hour) * 60 + t.tm_min;
}
Text period_stamp(Num ms, NSArray *zone) {
    Num t = ms / 1000 - (ms % 1000 < 0);
    struct tm tm = civil(zone[0], t);
    char b[100];
    strftime(b, sizeof b, zone ? "%a %F %T" : "%FT%T", &tm);
    if (zone) {
        Text abbr = [zone[0] abbreviationForDate:[NSDate dateWithTimeIntervalSince1970:t]];
        return F(@"%s %@", b, [zone[1] isEqual:@"UTC"] ? @"UTC" : abbr);
    }
    return ms % 1000 ? F(@"%s.%03lldZ", b, ms - t * 1000) : F(@"%sZ", b);
}
Num period_parse_time(Text s) {
    // timegm normalizes impossible dates, so compare the civil fields as well.
    if (!period_matches(s, "[0-9]{4}-[0-9]{2}-[0-9]{2}[Tt][0-9]{2}:[0-9]{2}:[0-9]{2}(?:[.][0-9]+)?(?:["
                           "Zz]|[-+][0-9]{2}:[0-9]{2})"))
        return INT64_MIN;
    int year, month, day, h, m, sec;
    const char *p = UTF(s);
    if (sscanf(p, "%4d-%2d-%2d%*c%2d:%2d:%2d", &year, &month, &day, &h, &m, &sec) != 6 || h > 23 ||
        m > 59 || sec > 60)
        return INT64_MIN;
    struct tm tm = {.tm_year = year - 1900,
                    .tm_mon = month - 1,
                    .tm_mday = day,
                    .tm_hour = h,
                    .tm_min = m,
                    .tm_sec = MIN(sec, 59)};
    time_t t = timegm(&tm);
    if (tm.tm_year != year - 1900 || tm.tm_mon != month - 1 || tm.tm_mday != day)
        return INT64_MIN;
    p += 19;
    Num ns = 0;
    if (*p == '.') {
        Num place = 100000000;
        while (*++p >= '0' && *p <= '9') {
            ns += (*p - '0') * place;
            place /= 10;
        }
    }
    if (*p == '+' || *p == '-') {
        int oh, om;
        if (sscanf(p + 1, "%2d:%2d", &oh, &om) != 2 || oh > 23 || om > 59)
            return INT64_MIN;
        t += (*p == '+' ? -1 : 1) * (oh * 3600 + om * 60);
    }
    if (sec == 60) {
        t++;
        gmtime_r(&t, &tm);
        if (tm.tm_mday != 1 || tm.tm_hour || tm.tm_min || tm.tm_sec)
            return INT64_MIN;
    }
    __int128 stamp = (__int128)t * 1000000000 + ns;
    return stamp < INT64_MIN || stamp > INT64_MAX ? INT64_MIN : t * 1000 + ns / 1000000;
}
Num period_mask(Num v, Num n) { return v | (1ULL << (n & 63)); }
bool period_bit(Num mask, Num bit) { return (mask & (1ULL << (bit & 63))) != 0; }
// posix_spawn avoids running Foundation inside a forked child. Never use a
// caller-supplied PID. Only reap or signal groups this process created.
#include <crt_externs.h>
static int spawn(const char *program, char **argv, char **env, Text cwd, int fd) {
    posix_spawnattr_t attr;
    posix_spawn_file_actions_t actions;
    posix_spawnattr_init(&attr);
    posix_spawn_file_actions_init(&actions);
    sigset_t defaults;
    sigemptyset(&defaults);
    sigaddset(&defaults, SIGPIPE);
    pid_t pid = -1;
    int e = posix_spawnattr_setflags(&attr, POSIX_SPAWN_SETPGROUP | POSIX_SPAWN_CLOEXEC_DEFAULT |
                                                POSIX_SPAWN_SETSIGDEF) ||
            posix_spawnattr_setsigdefault(&attr, &defaults) || posix_spawnattr_setpgroup(&attr, 0) ||
            posix_spawn_file_actions_addopen(&actions, 0, "/dev/null", O_RDONLY, 0) ||
            posix_spawn_file_actions_adddup2(&actions, fd, 1) ||
            posix_spawn_file_actions_adddup2(&actions, fd, 2) ||
            (cwd && posix_spawn_file_actions_addchdir_np(&actions, UTF(cwd))) ||
            posix_spawn(&pid, program, &actions, &attr, argv, env);
    posix_spawnattr_destroy(&attr);
    posix_spawn_file_actions_destroy(&actions);
    return e ? -1 : pid;
}
Num period_daemon(Text log) {
    int fd = open(UTF(log), O_CREAT | O_WRONLY | O_NOFOLLOW | O_APPEND | O_NONBLOCK, 0600);
    if (fd < 0)
        return -1;
    struct stat s;
    pid_t pid = -1;
    char *args[] = {(char *)UTF(period_executable()), "serve", NULL};
    if (!fstat(fd, &s) && S_ISREG(s.st_mode))
        pid = spawn(args[0], args, *_NSGetEnviron(), nil, fd);
    close(fd);
    return pid;
}
typedef struct {
    int pid, fd;
    bool truncated;
    size_t len;
    unsigned char bytes[16384];
} Child;
id period_launch(Text script, Text cwd, Map env) {
    int fds[2];
    if (pipe(fds))
        return nil;
    if (fcntl(fds[0], F_SETFL, O_NONBLOCK)) {
        close(fds[0]);
        close(fds[1]);
        return nil;
    }
    char *args[] = {"/bin/sh", "-c", (char *)UTF(script), NULL};
    Map vars = period_clone(NSProcessInfo.processInfo.environment);
    [vars removeObjectForKey:@"PERIOD_TOKEN"];
    [vars addEntriesFromDictionary:env];
    char **pairs = calloc(vars.count + 1, sizeof(char *));
    int i = 0;
    for (Text key in vars)
        pairs[i++] = (char *)UTF(F(@"%@=%@", key, vars[key]));
    int pid = spawn(args[0], args, pairs, cwd, fds[1]);
    free(pairs);
    close(fds[1]);
    if (pid < 0) {
        close(fds[0]);
        return nil;
    }
    NSMutableData *handle = [NSMutableData dataWithLength:sizeof(Child)];
    Child *c = handle.mutableBytes;
    c->pid = pid;
    c->fd = fds[0];
    return handle;
}
static void pump(Child *c, bool echo) {
    unsigned char block[16384];
    for (int i = 0; i < 32; i++) {
        ssize_t n = read(c->fd, block, sizeof block);
        if (n <= 0)
            break;
        if (echo)
            send_all(1, block, n);
        size_t take = MIN((size_t)n, sizeof c->bytes - c->len);
        memcpy(c->bytes + c->len, block, take);
        c->len += take;
        if (take < n)
            c->truncated = true;
    }
}
Num period_poll(NSMutableData *handle, bool echo) {
    Child *c = handle.mutableBytes;
    int status;
    pump(c, echo);
    int n = waitpid(c->pid, &status, WNOHANG);
    if (!n || (n < 0 && errno == EINTR))
        return -1;
    if (n > 0)
        kill(-c->pid, SIGKILL);
    pump(c, echo);
    close(c->fd);
    c->pid = 0;
    return n < 0 ? 125 : WIFEXITED(status) ? WEXITSTATUS(status) : 128 + WTERMSIG(status);
}
void period_kill(NSMutableData *handle) {
    Child *c = handle.mutableBytes;
    if (c && c->pid > 0) {
        kill(-c->pid, SIGKILL);
        while (waitpid(c->pid, NULL, 0) < 0 && errno == EINTR) {
        }
        close(c->fd);
        c->pid = 0;
    }
}
Text period_output(NSMutableData *h) {
    Child *c = h.mutableBytes;
    NSData *d = [NSData dataWithBytes:c->bytes length:c->len];
    Text out = as_text(d);
    if (out)
        return out;
    NSMutableString *s = [NSMutableString string];
    for (size_t i = 0; i < c->len;) {
        size_t n = 1;
        unsigned char b = c->bytes[i];
        if (b >= 0xc0)
            n = b < 0xe0 ? 2 : b < 0xf0 ? 3 : 4;
        Text v = n <= c->len - i ? as_text([NSData dataWithBytes:c->bytes + i length:n]) : nil;
        [s appendString:v ?: @"�"];
        i += v ? n : 1;
    }
    return s;
}
bool period_truncated(NSMutableData *h) { return ((Child *)h.mutableBytes)->truncated; }

// A single transfer per process, pumped alongside active jobs by Blood.
typedef struct {
    CURL *easy;
    CURLM *multi;
    struct curl_slist *headers;
} Request;
static size_t append_body(char *p, size_t size, size_t n, void *ctx) {
    NSMutableData *data = ctx;
    if (size * n + data.length > 4194304)
        return 0;
    [data appendBytes:p length:size * n];
    return size * n;
}
static Text header(CURL *curl, const char *name) {
    struct curl_header *h;
    return curl_easy_header(curl, name, 0, CURLH_HEADER, -1, &h) == CURLHE_OK ? (S(h->value) ?: @"") : @"";
}
void period_reset_http(Map request) {
    Request *r = [request[@"request"] mutableBytes];
    if (r && r->easy) {
        curl_multi_remove_handle(r->multi, r->easy);
        curl_easy_cleanup(r->easy);
        curl_multi_cleanup(r->multi);
        curl_slist_free_all(r->headers);
        r->easy = NULL;
    }
}
id period_http(Text url, Text token, Text tag, Text body) {
    NSMutableData *state = [NSMutableData dataWithLength:sizeof(Request)], *out = [NSMutableData data];
    Request *r = state.mutableBytes;
    CURL *c = r->easy = curl_easy_init();
    r->multi = curl_multi_init();
    if (!c || !r->multi) {
        if (c)
            curl_easy_cleanup(c);
        if (r->multi)
            curl_multi_cleanup(r->multi);
        return nil;
    }
    r->headers = curl_slist_append(NULL, UTF(F(@"Authorization: Bearer %@", token)));
    if (tag)
        r->headers = curl_slist_append(r->headers, UTF(F(@"If-%sMatch: %@", body ? "" : "None-", tag)));
    if (body) {
        r->headers = curl_slist_append(r->headers, "Content-Type: application/json");
        curl_easy_setopt(c, CURLOPT_COPYPOSTFIELDS, UTF(body));
        curl_easy_setopt(c, CURLOPT_CUSTOMREQUEST, "PUT");
    }
    curl_easy_setopt(c, CURLOPT_URL, UTF(url));
    curl_easy_setopt(c, CURLOPT_PROXY, "");
    curl_easy_setopt(c, CURLOPT_HTTPHEADER, r->headers);
    curl_easy_setopt(c, CURLOPT_TIMEOUT, 5L);
    curl_easy_setopt(c, CURLOPT_CONNECTTIMEOUT, 2L);
    curl_easy_setopt(c, CURLOPT_WRITEFUNCTION, append_body);
    curl_easy_setopt(c, CURLOPT_WRITEDATA, out);
    curl_multi_add_handle(r->multi, c);
    return @{@"request" : state, @"data" : out};
}
id period_response(Map request, bool wait) {
    Request *r = [request[@"request"] mutableBytes];
    if (!r)
        return @{};
    int running = 0, messages = 0;
    while (!curl_multi_perform(r->multi, &running) && running) {
        if (!wait)
            return nil;
        curl_multi_poll(r->multi, NULL, 0, 200, NULL);
    }
    CURLMsg *m = curl_multi_info_read(r->multi, &messages);
    long status = 0;
    if (m && m->data.result == CURLE_OK)
        curl_easy_getinfo(r->easy, CURLINFO_RESPONSE_CODE, &status);
    id result = @{
        @"status" : @(status),
        @"tag" : header(r->easy, "etag"),
        @"cache" : header(r->easy, "x-period-cache"),
        @"text" : as_text(request[@"data"]) ?: @""
    };
    period_reset_http(request);
    return result;
}
id period_words(Text s) {
    List a = period_arr();
    for (Text word in
         [s componentsSeparatedByCharactersInSet:NSCharacterSet.whitespaceAndNewlineCharacterSet])
        if (word.length)
            [a addObject:word];
    return a;
}
id period_capture(Text s, Key pattern) {
    NSRegularExpression *re = [NSRegularExpression regularExpressionWithPattern:S(pattern)
                                                                        options:0
                                                                          error:NULL];
    NSTextCheckingResult *m = [re firstMatchInString:s options:0 range:NSMakeRange(0, s.length)];
    if (!m)
        return nil;
    List matches = period_arr();
    for (int i = 0; i < m.numberOfRanges; i++)
        [matches addObject:[s substringWithRange:[m rangeAtIndex:i]]];
    return matches;
}
Text period_pad(Text s, Num width) {
    return s.length >= width ? s : [s stringByPaddingToLength:width withString:@" " startingAtIndex:0];
}
bool period_string_value(id value) { return [value isKindOfClass:NSString.class]; }
