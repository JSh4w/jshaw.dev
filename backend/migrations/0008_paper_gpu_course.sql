-- Turns the C++ course into a course towards GPU modelling and architecture:
-- the software side of hardware. Edit the brief later on /paper. Earlier
-- issues' lessons stay in the history, so the course carries on from them.
UPDATE paper_sections
SET title = 'GPU modelling and verification',
    items = 2,
    words = 350,
    prompt =
  'A daily course towards a job in GPU modelling and architecture (the software side of hardware). ' ||
  'Topics, roughly in this order, revisiting earlier ones when a later lesson needs them:' || char(10) ||
  '- GPU microarchitecture: SIMT, warps and scheduling, the memory hierarchy, caches and coherence, ' ||
  'tensor cores, interconnect' || char(10) ||
  '- Performance modelling: analytical and roofline models, cycle-approximate and cycle-accurate ' ||
  'simulators (Accel-Sim / GPGPU-Sim, gem5), transaction-level models in C++ and SystemC, ' ||
  'correlating a model against real hardware' || char(10) ||
  '- Verification: SystemVerilog for verification, assertions (SVA), UVM, constrained-random ' ||
  'stimulus, functional coverage, reference models and scoreboards' || char(10) ||
  '- Validation: pre- versus post-silicon, performance validation, debugging mismatches' || char(10) ||
  'First item: today''s lesson, building on the previous ones, with a concrete example (a few lines ' ||
  'of SystemVerilog or C++ are fine) and one question to think about. ' ||
  'Second item, headed "Morning reading": one high-quality paper, documentation page or talk on ' ||
  'today''s topic, with its URL.'
WHERE title = 'C++ and performance modelling';
