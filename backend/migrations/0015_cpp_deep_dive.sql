-- The C++ deep dive: a 'deepdive' section kind, printed last in one column,
-- that teaches one topic a day from cpp_syllabus. Sonnet picks the day's topic
-- from the next few not yet given, led by the Obsidian notes and the matmul
-- build's commits; `given` is the London date it was printed ('' until then).
--
-- SQLite cannot change a CHECK constraint in place, so the sections table is
-- rebuilt and its rows copied across (as in 0003, 0007, 0009, 0010 and 0012).

CREATE TABLE paper_sections_new (
  id        INTEGER PRIMARY KEY AUTOINCREMENT,
  position  INTEGER NOT NULL DEFAULT 0,
  kind      TEXT    NOT NULL CHECK (kind IN ('web', 'email', 'tldr', 'companion', 'course', 'newsletter',
                                             'project', 'reading', 'deepdive')),
  title     TEXT    NOT NULL,
  prompt    TEXT    NOT NULL,
  words     INTEGER NOT NULL DEFAULT 200,
  items     INTEGER NOT NULL DEFAULT 4,
  query     TEXT    NOT NULL DEFAULT '',  -- Gmail search, for TLDR and newsletter sections
  days      TEXT    NOT NULL DEFAULT ''   -- weekdays it runs, e.g. 'Mon'; empty = every day
);
INSERT INTO paper_sections_new (id, position, kind, title, prompt, words, items, query, days)
  SELECT id, position, kind, title, prompt, words, items, query, days FROM paper_sections;
DROP TABLE paper_sections;
ALTER TABLE paper_sections_new RENAME TO paper_sections;

INSERT INTO paper_sections (position, kind, title, prompt, words, items)
SELECT 99, 'deepdive', 'C++ deep dive',
  'A deep dive into one C++ topic, like a chapter of a good textbook: why it exists, what the compiler and ' ||
  'the machine actually do, how to use it well, worked examples, the classic mistakes, and where it shows up ' ||
  'in a cycle-accurate, bit-exact C++ model of a systolic-array matmul accelerator.',
  2200, 1
WHERE NOT EXISTS (SELECT 1 FROM paper_sections WHERE kind = 'deepdive');

CREATE TABLE IF NOT EXISTS cpp_syllabus (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  position   INTEGER NOT NULL,
  topic      TEXT    NOT NULL,
  reference  TEXT    NOT NULL DEFAULT '',
  given      TEXT    NOT NULL DEFAULT ''
);

-- Roughly the order of Stroustrup's "A Tour of C++" (3rd edition), deepened,
-- with the topics a performance and hardware modeller needs worked in.
-- References name chapters and C++ Core Guidelines sections to read alongside.
INSERT INTO cpp_syllabus (position, topic, reference) VALUES
  (1,  'RAII and deterministic destruction',
       'A Tour of C++, "Classes" and "Essential Operations"; C++ Core Guidelines, R (resource management)'),
  (2,  'Value categories and move semantics: lvalues, rvalues, std::move and what a move really does',
       'A Tour of C++, "Essential Operations"'),
  (3,  'The rule of zero, three and five',
       'A Tour of C++, "Essential Operations"; C++ Core Guidelines C.20 and C.21'),
  (4,  'Ownership with smart pointers: unique_ptr, shared_ptr, weak_ptr and their costs',
       'A Tour of C++, "Pointers and Containers"; C++ Core Guidelines, R'),
  (5,  'Exception safety guarantees and noexcept',
       'A Tour of C++, "Error Handling"; C++ Core Guidelines, E'),
  (6,  'const, constexpr and consteval',
       'A Tour of C++, "The Basics"; C++ Core Guidelines, Con'),
  (7,  'Object layout: sizeof, alignment, padding and trivially copyable types',
       'The C++ Programming Language (4th ed.), "Structures, Unions, and Enumerations"'),
  (8,  'Fixed-width integers, overflow and bit manipulation with <bit>, for bit-exact models',
       'A Tour of C++, "Numerics"; cppreference, <bit> and <cstdint>'),
  (9,  'Floating point in C++: IEEE 754, rounding modes, and emulating BF16 and FP8',
       'A Tour of C++, "Numerics"; Goldberg, "What Every Computer Scientist Should Know About Floating-Point Arithmetic"'),
  (10, 'Templates: function and class templates, deduction and instantiation',
       'A Tour of C++, "Templates"'),
  (11, 'Lambdas, closures, function objects and the cost of std::function',
       'A Tour of C++, "Templates"'),
  (12, 'Concepts and constrained generic code',
       'A Tour of C++, "Concepts and Generic Programming"'),
  (13, 'Variadic templates and fold expressions',
       'A Tour of C++, "Concepts and Generic Programming"'),
  (14, 'Static polymorphism: CRTP against virtual functions',
       'A Tour of C++, "Templates" and "Classes"'),
  (15, 'Virtual dispatch underneath: vtables, devirtualisation and the cost of polymorphism',
       'A Tour of C++, "Classes"'),
  (16, 'std::vector underneath: growth, iterator invalidation, reserve and emplace',
       'A Tour of C++, "Containers"'),
  (17, 'Associative containers: map against unordered_map, hashing and flat maps',
       'A Tour of C++, "Containers"'),
  (18, 'Non-owning views: std::span and std::string_view, and their lifetime traps',
       'A Tour of C++, "Strings and Regular Expressions" and "Pointers and Containers"'),
  (19, 'std::optional, std::variant and std::expected for error and state modelling',
       'A Tour of C++, "Pointers and Containers"'),
  (20, 'Iterators, ranges and views',
       'A Tour of C++, "Ranges"'),
  (21, 'The standard algorithms, and writing your own in their style',
       'A Tour of C++, "Algorithms"'),
  (22, 'Cache-friendly data layout: arrays of structs against structs of arrays',
       'C++ Core Guidelines, Per (performance)'),
  (23, 'Undefined behaviour, and finding it with sanitisers',
       'A Tour of C++, "The Basics"; C++ Core Guidelines, ES'),
  (24, 'Linkage, inline, the one-definition rule, and modules',
       'A Tour of C++, "Modularity"'),
  (25, 'Compile-time computation: constexpr algorithms and lookup tables',
       'A Tour of C++, "Concepts and Generic Programming"'),
  (26, 'Allocators and polymorphic memory resources (std::pmr)',
       'cppreference, std::pmr::memory_resource'),
  (27, 'Threads, mutexes, condition variables and std::jthread',
       'A Tour of C++, "Concurrency"'),
  (28, 'The memory model, atomics and memory ordering',
       'A Tour of C++, "Concurrency"; C++ Core Guidelines, CP'),
  (29, 'Coroutines and generators, and using them for event-driven simulation',
       'A Tour of C++, "Concurrency"'),
  (30, 'Testing and benchmarking C++: unit tests, Google Benchmark, and keeping the optimiser honest',
       'C++ Core Guidelines, Per.6');
