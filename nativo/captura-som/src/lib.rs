#![deny(unsafe_op_in_unsafe_fn)]

pub mod capture;
// Estrivisor: só a parte do Windows foi copiada (linux.rs e process_tree.rs ficaram de fora).
#[cfg(not(target_os = "windows"))]
compile_error!("captura-som do Estrivisor: só compila no Windows");
#[cfg(target_os = "windows")]
mod windows;

// Keep the Node runtime out of pure Rust unit-test executables.
#[cfg(all(feature = "node-addon", not(test)))]
mod addon;
