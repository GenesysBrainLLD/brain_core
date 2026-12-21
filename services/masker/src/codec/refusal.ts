// The refusals of the codec gbc/1, each with its code: what the caller gave, what a value or a dictionary holds, a blob
// before its content is read, and the content as the strict parser reads it. docs/architecture/formats/codec.md lists every code with its cause;
// the vectors give a blob for each refusal of an open.

export type CodecCode =
    // what the caller gave
    | 'bad_key' | 'bad_epoch' | 'bad_context' | 'bad_random' | 'cap_too_small'
    // what a dictionary or a value holds, at sealing; the shape its masked text shows, which sizes it
    | 'value_empty' | 'value_too_long' | 'value_not_well_formed' | 'bad_counter' | 'duplicate_counter' | 'bad_id' | 'duplicate_id'
    | 'duplicate_form' | 'bad_type' | 'too_many_pieces' | 'bad_shape'
    // a blob, before its content is read
    | 'no_pieces' | 'bad_length' | 'unknown_version' | 'epoch_out_of_range' | 'piece_epoch_mismatch' | 'material_unauthentic'
    // the content of a blob, read by the strict parser: a slot's mark past its width, or a value after a slot of none, is bad_slot
    | 'truncated' | 'varint_not_minimal' | 'varint_too_large' | 'unknown_run_type' | 'runs_out_of_order' | 'bad_slot'
    | 'ids_out_of_order' | 'unknown_entity_type' | 'invalid_utf8' | 'nonzero_padding' | 'padding_too_long' | 'bad_forms_part'
    // a page's occurrences, sealing and opening: a place past its identity's surfaces, an identity of none
    | 'bad_occurrence'
    // a computation's result, sealing and opening: a field out of its layout
    | 'bad_result'
    // a released answer, sealing and opening: no frame of its released place alone
    | 'bad_released';

/** A seal or an open the codec will not make, with its code. */
export class CodecRefused extends Error {
    readonly code: CodecCode;
    constructor(code: CodecCode, detail: string) {
        super(`${code}: ${detail}`);
        this.name = 'CodecRefused';
        this.code = code;
    }
}
// Frozen, as every class a masking decision reads (tools/boundaries/policyObjects.test.ts): no caller changes what a refusal is.
Object.freeze(CodecRefused.prototype);
Object.freeze(CodecRefused);

export function refuse(code: CodecCode, detail: string): never {
    throw new CodecRefused(code, detail);
}

/** Whether every surrogate of `s` is half of a pair: a lone one has no UTF-8, and an encoder would replace it in silence. */
export function wellFormed(s: string): boolean {
    for (let i = 0; i < s.length; i++) {
        const u = s.charCodeAt(i);
        if (u >= 0xd800 && u <= 0xdbff) {
            const v = s.charCodeAt(i + 1);
            if (!(v >= 0xdc00 && v <= 0xdfff)) return false;
            i++;
        } else if (u >= 0xdc00 && u <= 0xdfff) {
            return false;
        }
    }
    return true;
}
