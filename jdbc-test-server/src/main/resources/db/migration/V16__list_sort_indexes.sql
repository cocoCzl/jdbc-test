create index idx_jdbc_driver_package_created_at
    on jdbc_driver_package(created_at);

create index idx_database_connection_profile_created_at
    on database_connection_profile(created_at);

create index idx_database_connection_profile_adapter_created_at
    on database_connection_profile(adapter_id, created_at);
