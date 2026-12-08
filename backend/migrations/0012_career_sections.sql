-- Sections that push the career plan along:
--   project  'Matmul build': where the matmul-accel build is and the next step,
--            from the MATMUL notes in Obsidian and the repo's commits
--   reading  'Paper of the week': one paper a week from reading_list
--   a Jobs radar (a web section, Mondays only) and hiring signals in Companies
-- and a per-section `days` column (e.g. 'Mon' or 'Sat,Sun'; empty = every day).
--
-- SQLite cannot change a CHECK constraint in place, so the sections table is
-- rebuilt and its rows copied across (as in 0003, 0007, 0009 and 0010).

CREATE TABLE paper_sections_new (
  id        INTEGER PRIMARY KEY AUTOINCREMENT,
  position  INTEGER NOT NULL DEFAULT 0,
  kind      TEXT    NOT NULL CHECK (kind IN ('web', 'email', 'tldr', 'companion', 'course', 'newsletter',
                                             'project', 'reading')),
  title     TEXT    NOT NULL,
  prompt    TEXT    NOT NULL,
  words     INTEGER NOT NULL DEFAULT 200,
  items     INTEGER NOT NULL DEFAULT 4,
  query     TEXT    NOT NULL DEFAULT '',  -- Gmail search, for TLDR and newsletter sections
  days      TEXT    NOT NULL DEFAULT ''   -- weekdays it runs, e.g. 'Mon'; empty = every day
);
INSERT INTO paper_sections_new (id, position, kind, title, prompt, words, items, query)
  SELECT id, position, kind, title, prompt, words, items, query FROM paper_sections;
DROP TABLE paper_sections;
ALTER TABLE paper_sections_new RENAME TO paper_sections;

-- The reading list, read one paper a week in `position` order. `week` is the
-- Monday (London date) a paper was given to; empty until its week comes.
CREATE TABLE IF NOT EXISTS reading_list (
  id        INTEGER PRIMARY KEY AUTOINCREMENT,
  position  INTEGER NOT NULL,
  title     TEXT    NOT NULL,
  authors   TEXT    NOT NULL,
  year      INTEGER NOT NULL,
  why       TEXT    NOT NULL DEFAULT '',
  week      TEXT    NOT NULL DEFAULT ''
);

-- Picks up after MATMUL/Reading (FP8, MX, TPU, Roofline, Kung, SCALE-Sim, Sze et
-- al.), leaning towards comparing architectures and towards build sessions 05–08.
INSERT INTO reading_list (position, title, authors, year, why)
SELECT * FROM (
  SELECT 1, 'Eyeriss: A Spatial Architecture for Energy-Efficient Dataflow for Convolutional Neural Networks',
    'Chen, Emer and Sze', 2016, 'Row-stationary dataflow against your weight-stationary array: the "new architecture" stretch goal.'
  UNION ALL SELECT 2, 'MAESTRO: Understanding Reuse, Performance, and Hardware Cost of DNN Dataflows',
    'Kwon et al.', 2019, 'An analytical cost model for dataflows: the shape of build sessions 05 and 06.'
  UNION ALL SELECT 3, 'Timeloop: A Systematic Approach to DNN Accelerator Evaluation',
    'Parashar et al.', 2019, 'How mapping search and performance modelling are done for real accelerators.'
  UNION ALL SELECT 4, 'Gemmini: Enabling Systematic Deep-Learning Architecture Evaluation via Full-Stack Integration',
    'Genc et al.', 2021, 'An open systolic-array generator: the closest published relative of matmul-accel.'
  UNION ALL SELECT 5, 'Efficiently Scaling Transformer Inference',
    'Pope et al.', 2023, 'Prefill versus decode, partitioning and the memory wall: the backbone of session 08.'
  UNION ALL SELECT 6, 'Accel-Sim: An Extensible Simulation Framework for Validated GPU Modeling',
    'Khairy et al.', 2020, 'Correlating a model against real hardware: Stage 2 of your plan, and the modelling job itself.'
  UNION ALL SELECT 7, 'Think Fast: A Tensor Streaming Processor (TSP) for Accelerating Deep Learning Workloads',
    'Abts et al.', 2020, 'Groq''s deterministic, compiler-scheduled design: a very different answer to the same problem.'
  UNION ALL SELECT 8, 'TPU v4: An Optically Reconfigurable Supercomputer for Machine Learning with Hardware Support for Embeddings',
    'Jouppi et al.', 2023, 'Where the TPU went after the 2017 paper you have read, and why.'
  UNION ALL SELECT 9, 'Dissecting the NVIDIA Volta GPU Architecture via Microbenchmarking',
    'Jia et al.', 2018, 'How to measure real hardware to calibrate a model.'
  UNION ALL SELECT 10, 'Plasticine: A Reconfigurable Architecture for Parallel Patterns',
    'Prabhakar et al.', 2017, 'Reconfigurable dataflow (the roots of SambaNova): another architecture family.'
  UNION ALL SELECT 11, 'FlashAttention: Fast and Memory-Efficient Exact Attention with IO-Awareness',
    'Dao et al.', 2022, 'Roofline thinking applied to one kernel: data movement, not FLOPs, sets the speed.'
  UNION ALL SELECT 12, 'Efficient Memory Management for Large Language Model Serving with PagedAttention',
    'Kwon et al.', 2023, 'The serving side of inference that Modal and Baseten live on.'
)
WHERE NOT EXISTS (SELECT 1 FROM reading_list);

-- The build leads the paper.
INSERT INTO paper_sections (position, kind, title, prompt, words, items)
SELECT 0, 'project', 'Matmul build',
  'My systolic-array matmul accelerator (matmul-accel), built in sessions 00–08 from MATMUL/Build Plan, ' ||
  '5 hours a week: a 3-hour Saturday block, 45 minutes of planning on Sunday morning, and two weekday hours. ' ||
  'First item, "Where you are": the session I am on, what its done-when list still needs, and when I last ' ||
  'committed, said plainly. Second item: the one concrete next step for today''s time. On Friday, the task for ' ||
  'Saturday''s block; on Saturday, today''s block; on Sunday, the 45-minute planning questions.',
  160, 2
WHERE NOT EXISTS (SELECT 1 FROM paper_sections WHERE kind = 'project');

INSERT INTO paper_sections (position, kind, title, prompt, words, items)
SELECT (SELECT COALESCE(MAX(position), 0) + 1 FROM paper_sections), 'reading', 'Paper of the week',
  'Help me read this week''s paper a part a day, and connect it to my matmul accelerator build and the ' ||
  'architecture and modelling jobs I am aiming for.',
  180, 2
WHERE NOT EXISTS (SELECT 1 FROM paper_sections WHERE kind = 'reading');

INSERT INTO paper_sections (position, kind, title, prompt, words, items, days)
SELECT (SELECT COALESCE(MAX(position), 0) + 1 FROM paper_sections), 'web', 'Jobs radar',
  'Open roles posted or still open in the last few weeks, from the companies'' own careers pages, at: Fractile, ' ||
  'Modal, Baseten, Tendrils Compute, Groq, Tenstorrent, Graphcore, Arm, NVIDIA (UK), Imagination Technologies. ' ||
  'Only roles in performance or architecture modelling, design verification, compute architecture, GPU or ' ||
  'accelerator software, or inference infrastructure, that are not senior-only. London, Bristol, Cambridge or ' ||
  'remote UK first. Me: Cambridge MEng, about 3 years of GPU datapath verification and bit-exact C++ models at ' ||
  'Imagination, now a founding engineer at a startup, building a systolic-array matmul accelerator model in C++. ' ||
  'For each role: title, company, location, link, and one line on what it asks for that I should strengthen.',
  220, 5, 'Mon'
WHERE NOT EXISTS (SELECT 1 FROM paper_sections WHERE title = 'Jobs radar');

-- Hiring signals: funding and new roles at the companies I follow are opportunities.
UPDATE paper_sections
SET prompt = prompt || char(10) ||
  'When a company raised money, opened an office or posted roles in modelling, verification, architecture or ' ||
  'inference infrastructure, start that item''s headline with "Opportunity:" and give its careers page.'
WHERE title = 'Companies I follow' AND prompt NOT LIKE '%Opportunity:%';

-- The Daily Jonty section only adds what the rest missed, so it stays last.
UPDATE paper_sections SET position = (SELECT MAX(position) + 1 FROM paper_sections) WHERE kind = 'companion';
