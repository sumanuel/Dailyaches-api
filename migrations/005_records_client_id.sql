-- An id made by the app for each new record. Sending the same one again (a retry
-- after a lost answer, or a record saved without connection) returns the record
-- that already exists instead of creating another.
alter table records add column if not exists client_id varchar(64) null;
create unique index if not exists records_user_client_id
  on records (user_id, client_id)
  where client_id is not null;
