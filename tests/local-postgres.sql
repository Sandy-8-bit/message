-- Run in a NEW, empty, isolated cluster only. The extension stubs cannot contact the network.
\set ON_ERROR_STOP on
create role authenticated;
create role anon;
create role service_role bypassrls;
create schema auth;
create table auth.users(id uuid primary key);
create schema net;
create schema vault;
create schema cron;
create schema storage;
create table storage.buckets(id text,name text,public bool,file_size_limit bigint,allowed_mime_types text[]);
create table vault.decrypted_secrets(name text,decrypted_secret text);
create function net.http_post(url text,headers jsonb,body jsonb,timeout_milliseconds integer) returns int language sql as 'select 1';
create function cron.schedule(text,text,text) returns int language sql as 'select 1';
