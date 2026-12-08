const statuses = ['found', 'invalid', 'missing', 'empty'];

export async function createLookup(wasmBytes) {
  const decoder = new TextDecoder();
  const encoder = new TextEncoder();
  let wasm;
  let rows = [];
  const imports = {
    env: {
      result(status, phone, phoneLength, carrier, carrierLength, province, provinceLength, city, cityLength) {
        const read = (pointer, length) => decoder.decode(
          new Uint8Array(wasm.memory.buffer, pointer, length),
        );
        rows.push({
          status: statuses[status],
          cells: [
            read(phone, phoneLength),
            read(carrier, carrierLength),
            read(province, provinceLength),
            read(city, cityLength),
          ],
        });
      },
    },
  };
  wasm = (await WebAssembly.instantiate(wasmBytes, imports)).instance.exports;
  if (!wasm.load()) throw new Error('号段库校验失败');
  function write(value) {
    const input = encoder.encode(value);
    const pointer = wasm.prepare_input(input.length);
    new Uint8Array(wasm.memory.buffer, pointer, input.length).set(input);
  }
  return {
    isHeader(value) {
      write(value);
      return Boolean(wasm.input_is_header());
    },
    lookup(value, batch = false) {
      write(value);
      rows = [];
      wasm.lookup_input(batch);
      return rows;
    },
  };
}
