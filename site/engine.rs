#[path = "../src/lookup.rs"]
mod lookup;
#[path = "../src/numbers.rs"]
mod numbers;

use std::cell::{LazyCell, RefCell};

use lookup::{Database, Lookup, Status};

thread_local! {
    static DATABASE: LazyCell<Result<Database, String>> = LazyCell::new(Database::load);
    static INPUT: RefCell<Vec<u8>> = const { RefCell::new(Vec::new()) };
}

#[link(wasm_import_module = "env")]
unsafe extern "C" {
    fn result(
        status: u32,
        phone: *const u8,
        phone_len: usize,
        carrier: *const u8,
        carrier_len: usize,
        province: *const u8,
        province_len: usize,
        city: *const u8,
        city_len: usize,
    );
}

#[unsafe(no_mangle)]
pub extern "C" fn load() -> bool {
    DATABASE.with(|database| database.is_ok())
}

#[unsafe(no_mangle)]
pub extern "C" fn prepare_input(size: usize) -> *mut u8 {
    INPUT.with_borrow_mut(|input| {
        input.resize(size, 0);
        input.as_mut_ptr()
    })
}

#[unsafe(no_mangle)]
pub extern "C" fn lookup_input(batch: bool) {
    INPUT.with_borrow(|input| {
        let input = std::str::from_utf8(input).expect("browser input is UTF-8");
        DATABASE.with(|database| {
            let database = database.as_ref().expect("browser has loaded the database");
            if batch {
                for number in numbers::batch_values(input) {
                    let expanded = numbers::scientific_phone(number);
                    emit(database.lookup(expanded.as_deref().unwrap_or(number)));
                }
            } else {
                emit(database.lookup(input));
            }
        });
    });
}

#[unsafe(no_mangle)]
pub extern "C" fn input_is_header() -> bool {
    INPUT.with_borrow(|input| {
        numbers::is_header(std::str::from_utf8(input).expect("browser input is UTF-8"))
    })
}

fn emit(row: Lookup) {
    let status = match row.status {
        Status::Found => 0,
        Status::Invalid => 1,
        Status::Missing => 2,
        Status::Empty => 3,
    };
    // The browser copies these strings synchronously before this row is dropped.
    unsafe {
        result(
            status,
            row.phone.as_ptr(),
            row.phone.len(),
            row.carrier.as_ptr(),
            row.carrier.len(),
            row.province.as_ptr(),
            row.province.len(),
            row.city.as_ptr(),
            row.city.len(),
        );
    }
}
