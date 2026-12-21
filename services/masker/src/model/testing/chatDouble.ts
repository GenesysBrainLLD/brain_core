// A double of the masker's chat model (model/port.ts), for the masker's suites and the worlds whose lessons script none: each call kept,
// answered by `answer` where a suite gives one; with none, a call no lesson expects fails, as a model the deployment never configured would.
// The client's own double stands behind the real port where a lesson scripts the model (tools/sealed/testing/world.ts).

import type { ChatAnswered, ChatCall, ChatPort } from '../port.ts';

export function chatDouble(answer?: (call: ChatCall) => ChatAnswered | Promise<ChatAnswered>): ChatPort & { readonly calls: ChatCall[] } {
    const calls: ChatCall[] = [];
    return {
        calls,
        async complete(call: ChatCall): Promise<ChatAnswered> {
            calls.push(call);
            if (answer === undefined) throw new Error('no chat model answers in this suite');
            return answer(call);
        },
    };
}
