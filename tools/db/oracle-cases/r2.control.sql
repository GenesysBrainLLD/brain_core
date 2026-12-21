CREATE TABLE "oracle_r2_control"."oracle_case" (
    "value" text,
    CONSTRAINT "case_check" CHECK (value <> 'blocked')
);




