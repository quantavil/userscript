/**
 * Builds the browser Web Worker bootstrap script for the single-threaded Julia WASM module.
 *
 * The worker reads the WASM blob URL from `self.location.hash` (matching Stockfish's
 * ResourceWorker convention), queues incoming UCI lines, and steps iterative deepening over a
 * `MessageChannel` so `stop` and `ponderhit` messages are handled cooperatively mid-search.
 */
export function createJuliaWorkerSource(): string {
  return `'use strict';
(function() {
  var wasmUrl = decodeURIComponent((self.location.hash || '').slice(1));
  var exports = null;
  var memory = null;
  var queue = [];
  var searching = false;
  var channel = new MessageChannel();
  var encoder = new TextEncoder();
  var decoder = new TextDecoder();

  function writeUtf8(str) {
    var bytes = encoder.encode(str);
    var ptr = exports.julia_alloc(bytes.length);
    new Uint8Array(memory.buffer, ptr, bytes.length).set(bytes);
    return { ptr: ptr, len: bytes.length };
  }

  function callString(fn, str) {
    var buf = writeUtf8(str);
    try {
      return fn(buf.ptr, buf.len);
    } finally {
      exports.julia_free(buf.ptr, buf.len);
    }
  }

  function drainQueue() {
    while (!searching && queue.length > 0 && exports) {
      var cmd = queue.shift();
      if (!cmd) continue;
      if (cmd === 'quit') {
        try { self.close(); } catch (_) {}
        return;
      }
      if (cmd === 'go' || cmd.indexOf('go ') === 0) {
        searching = true;
        var more = callString(exports.julia_go_start, cmd);
        if (more) {
          channel.port2.postMessage(null);
        } else {
          searching = false;
        }
      } else {
        callString(exports.julia_cmd, cmd);
      }
    }
  }

  channel.port1.onmessage = function() {
    if (!searching || !exports) return;
    var more = exports.julia_go_step();
    if (more) {
      channel.port2.postMessage(null);
    } else {
      searching = false;
      drainQueue();
    }
  };

  self.onmessage = function(event) {
    var cmd = String(event.data || '').trim();
    if (!cmd) return;
    if (cmd === 'stop' || cmd === 'ponderhit') {
      if (exports) callString(exports.julia_cmd, cmd);
      return;
    }
    if (cmd === 'quit') {
      if (exports && searching) callString(exports.julia_cmd, 'stop');
      queue.length = 0;
      queue.push('quit');
      if (!searching) drainQueue();
      return;
    }
    queue.push(cmd);
    if (!searching && exports) drainQueue();
  };

  var imports = {
    env: {
      js_now_ms: function() { return performance.now(); },
      js_emit: function(ptr, len) {
        var line = decoder.decode(new Uint8Array(memory.buffer, ptr, len));
        self.postMessage(line);
      }
    }
  };

  fetch(wasmUrl)
    .then(function(res) {
      if (!res.ok) throw new Error('Julia WASM fetch failed: ' + res.status);
      return res.arrayBuffer();
    })
    .then(function(bytes) { return WebAssembly.instantiate(bytes, imports); })
    .then(function(result) {
      exports = result.instance.exports;
      memory = exports.memory;
      exports.julia_init();
      drainQueue();
    })
    .catch(function(err) {
      setTimeout(function() { throw err; }, 0);
    });
})();`;
}
