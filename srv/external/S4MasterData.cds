/**
 * Mock of an S/4HANA master-data OData API.
 * In development, `cds watch` serves this service in-process with the CSV data
 * from srv/external/data ("mocking"). In production, cds.requires.S4MasterData
 * would point to a BTP destination for the real API; no code changes needed.
 */
@cds.external
service S4MasterData {
  entity A_Developer {
    key DeveloperCode : String(20);
        FullName      : String(100);
        EmailAddress  : String(255);
        LoginUser     : String(100);
        IsBlocked     : Boolean;
  }

  entity A_Stream {
    key StreamCode : String(20);
        StreamName : String(100);
        IsActive   : Boolean;
  }
}
