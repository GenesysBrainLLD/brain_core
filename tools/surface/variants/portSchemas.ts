// THE GATE'S OWN VARIANTS OF RULE D: one for each check of a schema's vocabulary (packages/surface/src/jsonSchema.ts,
// checkSchema) that no other variant and no test of the gate proves, so that the check's call of problem( taken out
// alone is red here, where every other suite of the gate stays green. The variants of mutations.ts, series22.ts and
// variants22.ts reach five of rule d's checks -- an unknown keyword, a type that is no type, a required name not among
// the properties, an empty enum, an unknown format --; these are the others. Each names its check by its words and its
// line in jsonSchema.ts, a number that moves with the file: what is proved is the check. Each changes one schema of
// the projects (Project, ProjectPage) and expects its check's line at the schema's own place, from the declaration, so
// that another check printing the same words elsewhere does not stand in for it. Two mark a member of the listing a
// secret, which the CLI's view prints whole: they carry the probe's expectation.

import { DECLARATION } from './names.ts';
import { obj, prop, sch } from './helpers.ts';
import type { DeclarationMutation, Expected, JsonObject, ProbeExpectation, Variant } from './types.ts';

const PROJECT = '#/components/schemas/Project';
const PAGE = '#/components/schemas/ProjectPage';

/** A variant of the gate's own: the check of rule d it is for, by its line in jsonSchema.ts and its words. */
function check(line: number, words: string, id: string, mutate: DeclarationMutation, at: string, message: string, note: string,
    probe?: ProbeExpectation): Variant {
    const expect: readonly Expected[] = [{ source: DECLARATION, message: `${at}: ${message}` }];
    return { id, origin: { file: 'port', name: `jsonSchema.ts:${line} d: ${words}` }, target: 'declaration', mutate, expect, note, ...(probe === undefined ? {} : { probe }) };
}

const project = (d: JsonObject): JsonObject => sch(d, 'Project');
const properties = (d: JsonObject): JsonObject => obj(project(d).properties, 'the project\'s properties');
const name = (d: JsonObject): JsonObject => prop(project(d), 'name');
const data = (d: JsonObject): JsonObject => prop(sch(d, 'ProjectPage'), 'data');

export const PORT_SCHEMAS: readonly Variant[] = [
    check(153, 'a schema that is not an object', 'port_schema_not_an_object',
        (d) => { properties(d).name = 3; }, `${PROJECT}/properties/name`, 'a schema that is not an object',
        'a property whose schema is a number: neither an object nor a boolean'),
    check(165, 'a type in a list that is no type', 'port_schema_type_list_with_no_type',
        (d) => { name(d).type = ['string', 'banana']; }, `${PROJECT}/properties/name`, "type 'banana' is not a JSON Schema type",
        'a list of types holding one JSON Schema has not (a lone type that is none is the model\'s variant)'),
    check(166, 'a list of types repeating one', 'port_schema_type_list_repeated',
        (d) => { name(d).type = ['string', 'string']; }, `${PROJECT}/properties/name`, "type ['string', 'string'] repeats a type",
        'a list of types naming one twice'),
    check(168, 'a type that is neither a type nor a list of types', 'port_schema_type_a_number',
        (d) => { name(d).type = 3; }, `${PROJECT}/properties/name`, 'type 3 is neither a type nor a list of types',
        'a type written as a number'),
    check(174, 'properties that are not an object', 'port_schema_properties_a_list',
        (d) => { project(d).properties = []; }, PROJECT, 'properties is not an object',
        'the properties written as a list'),
    check(179, 'required that is not a list of distinct names', 'port_schema_required_repeated',
        (d) => { project(d).required = ['projectId', 'projectId']; }, PROJECT, 'required is not a list of distinct names',
        'a required name listed twice'),
    check(181, 'required without properties', 'port_schema_required_without_properties',
        (d) => { delete project(d).properties; }, PROJECT, 'required without properties',
        'an object that requires names and declares no properties'),
    check(189, 'an enum repeating a value', 'port_schema_enum_repeated',
        (d) => { prop(project(d), 'role').enum = ['owner', 'owner']; }, `${PROJECT}/properties/role`, 'enum repeats a value',
        'a role listed twice in its enum'),
    check(192, 'a composition that is empty or no list', 'port_schema_any_of_empty',
        (d) => { project(d).anyOf = []; }, PROJECT, 'anyOf is empty or not a list',
        'an anyOf with no branch, which no instance matches'),
    check(195, 'additionalProperties that is neither a boolean nor a schema', 'port_schema_additional_properties_a_number',
        (d) => { project(d).additionalProperties = 3; }, PROJECT, 'additionalProperties is neither a boolean nor a schema',
        'additionalProperties written as a number'),
    check(197, 'a bound that is not a number', 'port_schema_minimum_a_string',
        (d) => { properties(d).count = { type: 'integer', minimum: 'zero' }; }, `${PROJECT}/properties/count`, 'minimum is not a number',
        'a minimum written as a word'),
    check(198, 'a minimum above the maximum', 'port_schema_minimum_above_maximum',
        (d) => { properties(d).count = { type: 'integer', minimum: 5, maximum: 1 }; }, `${PROJECT}/properties/count`, 'minimum above maximum',
        'bounds no number lies between'),
    check(200, 'a length bound that is not a non-negative integer', 'port_schema_min_length_negative',
        (d) => { name(d).minLength = -1; }, `${PROJECT}/properties/name`, 'minLength is not a non-negative integer',
        'a negative minimum length'),
    check(201, 'a lower length bound above the upper', 'port_schema_min_length_above_max_length',
        (d) => { name(d).minLength = 5; name(d).maxLength = 1; }, `${PROJECT}/properties/name`, 'minLength above maxLength',
        'lengths no string has'),
    check(203, 'uniqueItems that is not a boolean', 'port_schema_unique_items_a_word',
        (d) => { data(d).uniqueItems = 'yes'; }, `${PAGE}/properties/data`, 'uniqueItems is not a boolean',
        'uniqueItems written as a word'),
    check(205, 'a pattern that is not a string', 'port_schema_pattern_a_number',
        (d) => { name(d).pattern = 3; }, `${PROJECT}/properties/name`, 'pattern is not a string',
        'a pattern written as a number'),
    check(210, 'a pattern that does not compile', 'port_schema_pattern_not_compiling',
        (d) => { name(d).pattern = '('; }, `${PROJECT}/properties/name`, 'pattern does not compile: ',
        'a pattern with a group it never closes'),
    check(216, 'a $ref that does not resolve', 'port_schema_ref_unresolved',
        (d) => { data(d).items = { $ref: 'Project' }; }, `${PAGE}/properties/data/items`, '$ref Project does not resolve',
        "the page's items named by a bare name, no pointer into the document: the walk of every pointer (rules.ts, walkRefs) "
            + "reads only those that begin with #/, and prints a pointer that does not resolve in the same words as this check"),
    check(218, 'a $ref beside another keyword', 'port_schema_ref_beside_a_title',
        (d) => { data(d).items = { $ref: PROJECT, title: 'A project' }; }, `${PAGE}/properties/data/items`, "$ref beside ['title']",
        'a $ref with a title beside it: only a description may be'),
    check(220, 'a description that is not a string', 'port_schema_description_a_number',
        (d) => { name(d).description = 3; }, `${PROJECT}/properties/name`, 'description is not a string',
        'a description written as a number'),
    check(222, 'x-gb-secret that is not true', 'port_schema_secret_false',
        (d) => { name(d)['x-gb-secret'] = false; }, `${PROJECT}/properties/name`, 'x-gb-secret is not true',
        'the marker of a secret written false: it is there or absent, never false',
        { verdict: 'red', from: 'port', why: "the probe reads the marker's presence: the project's name a secret, whose canary reaches the "
            + 'stdout of gb projects list, which prints the response whole' }),
    check(223, 'x-gb-secret on a schema that is not a string', 'port_schema_secret_on_an_integer',
        (d) => { properties(d).count = { type: 'integer', 'x-gb-secret': true }; }, `${PROJECT}/properties/count`,
        'x-gb-secret on a schema that is not a string',
        'a secret that is a number: a secret is a string',
        { verdict: 'red', from: 'port', why: 'a secret in the projects listed, which the CLI view of gb projects list, the response whole, cannot omit' }),
    check(228, 'x-gb-outcome-by-state that does not resolve', 'port_schema_outcome_map_unresolved',
        (d) => { project(d)['x-gb-outcome-by-state'] = { succeeded: '#/components/schemas/ProjectGone' }; }, PROJECT,
        'x-gb-outcome-by-state is not a map of states to resolving pointers',
        'the map of the states to their outcomes naming a component the declaration does not hold'),
    check(234, 'items that are not a schema', 'port_schema_items_a_number',
        (d) => { data(d).items = 3; }, `${PAGE}/properties/data`, 'items is not a schema',
        "the page's items written as a number"),
    check(241, '$defs that is not an object', 'port_schema_defs_a_list',
        (d) => { project(d).$defs = []; }, PROJECT, '$defs is not an object',
        '$defs written as a list'),
    // a keyword and a type as pyRepr prints them: in double quotes when they hold a single quote and no double one
    check(178, 'an unknown keyword, as repr prints it', 'port_schema_keyword_with_a_quote',
        (d) => { project(d)["x'y"] = true; }, PROJECT, `unknown JSON Schema keyword "x'y"`,
        'a keyword holding a quote: repr writes it in double quotes, the port wrote it in single ones'),
    check(183, 'a type that is no type, as repr prints it', 'port_schema_type_with_a_quote',
        (d) => { name(d).type = "str'ing"; }, `${PROJECT}/properties/name`, `type "str'ing" is not a JSON Schema type`,
        'a type holding a quote, as repr writes it'),
    check(186, 'a type in a list that is no type, as repr prints it', 'port_schema_type_list_with_a_quote',
        (d) => { name(d).type = ['string', "ban'ana"]; }, `${PROJECT}/properties/name`, `type "ban'ana" is not a JSON Schema type`,
        'a type in a list holding a quote, as repr writes it'),
    // a tuple's places: a list of schemas, none of them left unread
    check(229, "a tuple's places that are empty or no list", 'port_schema_prefix_items_empty',
        (d) => { data(d).prefixItems = []; }, `${PAGE}/properties/data`, 'prefixItems is empty or not a list',
        "the page's places a list of none, which draft 2020-12 refuses: a tuple holds a place at least"),
    check(275, "a tuple's place that is not a schema", 'port_schema_prefix_items_a_number',
        (d) => { data(d).prefixItems = [3]; }, `${PAGE}/properties/data/prefixItems/0`, 'a schema that is not an object',
        "the page's first place written as a number: each place is read as a schema is"),
];
