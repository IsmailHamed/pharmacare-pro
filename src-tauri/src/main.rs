// Prevents additional console window on Windows in release, DO NOT REMOVE!!
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::fs;
use std::path::PathBuf;
use std::process::Command;
use std::time::UNIX_EPOCH;
use tauri::Manager;

#[cfg(target_os = "windows")]
use std::os::windows::process::CommandExt;

#[cfg(target_os = "windows")]
const CREATE_NO_WINDOW: u32 = 0x08000000;

const AUTO_BACKUP_PREFIX: &str = "PharmaCare_AutoBackup_";
const AUTO_BACKUP_EXT: &str = ".json";

fn resolve_auto_backup_dir(app: &tauri::AppHandle, custom_dir: &str) -> Result<PathBuf, String> {
    let trimmed = custom_dir.trim();
    if !trimmed.is_empty() {
        return Ok(PathBuf::from(trimmed));
    }

    let base = app
        .path()
        .app_data_dir()
        .unwrap_or_else(|_| std::env::temp_dir().join("PharmaCarePro"));

    Ok(base.join("AutoBackups"))
}

fn sanitize_backup_filename(name: &str) -> Result<String, String> {
    let trimmed = name.trim();
    if trimmed.is_empty()
        || trimmed.contains('/')
        || trimmed.contains('\\')
        || trimmed.contains("..")
        || !trimmed.starts_with(AUTO_BACKUP_PREFIX)
        || !trimmed.ends_with(AUTO_BACKUP_EXT)
    {
        return Err("Invalid auto-backup file name".to_string());
    }
    Ok(trimmed.to_string())
}

/// جلب المسار الافتراضي لمجلد النسخ الاحتياطي التلقائي
#[tauri::command]
fn get_default_auto_backup_dir(app: tauri::AppHandle) -> Result<String, String> {
    let dir = resolve_auto_backup_dir(&app, "")?;
    Ok(dir.to_string_lossy().to_string())
}

/// حفظ نسخة احتياطية تلقائية بأمان (كتابة ذرية) مع تطبيق سياسة التدوير وحذف الأقدم
#[tauri::command]
async fn save_auto_backup(
    app: tauri::AppHandle,
    backup_dir: String,
    file_name: String,
    content: String,
    retention_count: usize,
) -> Result<String, String> {
    let safe_name = sanitize_backup_filename(&file_name)?;
    let dir = resolve_auto_backup_dir(&app, &backup_dir)?;

    fs::create_dir_all(&dir)
        .map_err(|e| format!("Failed to create auto-backup directory: {}", e))?;

    let target_path = dir.join(&safe_name);
    let tmp_path = dir.join(format!("{}.tmp", safe_name));

    fs::write(&tmp_path, content.as_bytes())
        .map_err(|e| format!("Failed to write temporary backup file: {}", e))?;

    if target_path.exists() {
        let _ = fs::remove_file(&target_path);
    }

    fs::rename(&tmp_path, &target_path)
        .map_err(|e| format!("Failed to finalize backup file: {}", e))?;

    // تطبيق سياسة الاحتفاظ بآخر N نسخ فقط
    let max_keep = retention_count.max(1);
    if let Ok(entries) = fs::read_dir(&dir) {
        let mut files: Vec<(u128, String, PathBuf)> = entries
            .flatten()
            .filter_map(|entry| {
                let path = entry.path();
                if !path.is_file() {
                    return None;
                }
                let name = path.file_name()?.to_string_lossy().to_string();
                if !name.starts_with(AUTO_BACKUP_PREFIX) || !name.ends_with(AUTO_BACKUP_EXT) {
                    return None;
                }
                let modified_ms = entry
                    .metadata()
                    .ok()
                    .and_then(|m| m.modified().ok())
                    .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
                    .map(|d| d.as_millis())
                    .unwrap_or(0);
                Some((modified_ms, name, path))
            })
            .collect();

        files.sort_by(|a, b| b.0.cmp(&a.0).then_with(|| b.1.cmp(&a.1)));

        for (_, _, old_path) in files.into_iter().skip(max_keep) {
            let _ = fs::remove_file(old_path);
        }
    }

    Ok(target_path.to_string_lossy().to_string())
}

/// سرد النسخ الاحتياطية التلقائية المتوفرة: [fileName, filePath, sizeBytes, modifiedMs]
#[tauri::command]
async fn list_auto_backups(
    app: tauri::AppHandle,
    backup_dir: String,
) -> Result<Vec<Vec<String>>, String> {
    let dir = resolve_auto_backup_dir(&app, &backup_dir)?;
    if !dir.exists() {
        return Ok(vec![]);
    }

    let entries = fs::read_dir(&dir)
        .map_err(|e| format!("Failed to read auto-backup directory: {}", e))?;

    let mut items: Vec<(u128, String, String, u64)> = entries
        .flatten()
        .filter_map(|entry| {
            let path = entry.path();
            if !path.is_file() {
                return None;
            }
            let name = path.file_name()?.to_string_lossy().to_string();
            if !name.starts_with(AUTO_BACKUP_PREFIX) || !name.ends_with(AUTO_BACKUP_EXT) {
                return None;
            }
            let meta = entry.metadata().ok()?;
            let modified_ms = meta
                .modified()
                .ok()
                .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
                .map(|d| d.as_millis())
                .unwrap_or(0);
            Some((
                modified_ms,
                name,
                path.to_string_lossy().to_string(),
                meta.len(),
            ))
        })
        .collect();

    items.sort_by(|a, b| b.0.cmp(&a.0).then_with(|| b.1.cmp(&a.1)));

    Ok(items
        .into_iter()
        .map(|(modified_ms, name, path, size)| {
            vec![name, path, size.to_string(), modified_ms.to_string()]
        })
        .collect())
}

/// قراءة محتوى نسخة احتياطية تلقائية محددة للاستعادة
#[tauri::command]
async fn read_auto_backup(
    app: tauri::AppHandle,
    backup_dir: String,
    file_name: String,
) -> Result<String, String> {
    let safe_name = sanitize_backup_filename(&file_name)?;
    let dir = resolve_auto_backup_dir(&app, &backup_dir)?;
    let path = dir.join(safe_name);

    fs::read_to_string(&path).map_err(|e| format!("Failed to read backup file: {}", e))
}

/// حذف نسخة احتياطية تلقائية محددة
#[tauri::command]
async fn delete_auto_backup(
    app: tauri::AppHandle,
    backup_dir: String,
    file_name: String,
) -> Result<bool, String> {
    let safe_name = sanitize_backup_filename(&file_name)?;
    let dir = resolve_auto_backup_dir(&app, &backup_dir)?;
    let path = dir.join(safe_name);

    if path.exists() {
        fs::remove_file(&path).map_err(|e| format!("Failed to delete backup file: {}", e))?;
    }
    Ok(true)
}

/// فتح مجلد النسخ الاحتياطية التلقائية في مستكشف ويندوز
#[tauri::command]
async fn open_backup_folder(app: tauri::AppHandle, backup_dir: String) -> Result<(), String> {
    let dir = resolve_auto_backup_dir(&app, &backup_dir)?;
    fs::create_dir_all(&dir)
        .map_err(|e| format!("Failed to create auto-backup directory: {}", e))?;

    #[cfg(target_os = "windows")]
    {
        Command::new("explorer")
            .arg(&dir)
            .spawn()
            .map_err(|e| format!("Failed to open Explorer: {}", e))?;
    }

    Ok(())
}

/// فتح نافذة اختيار مجلد مخصص للنسخ الاحتياطي (مثل القرص D أو فلاشة خارجية)
#[tauri::command]
async fn pick_backup_folder() -> Result<Option<String>, String> {
    #[cfg(target_os = "windows")]
    {
        let ps_script = r#"
            Add-Type -AssemblyName System.Windows.Forms
            $dialog = New-Object System.Windows.Forms.FolderBrowserDialog
            $dialog.Description = 'Select PharmaCare Pro Auto-Backup Folder'
            $dialog.ShowNewFolderButton = $true
            if ($dialog.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) {
                Write-Output $dialog.SelectedPath
            }
        "#;

        let output = Command::new("powershell")
            .args(["-NoProfile", "-NonInteractive", "-STA", "-Command", ps_script])
            .creation_flags(CREATE_NO_WINDOW)
            .output()
            .map_err(|e| format!("Failed to open folder picker: {}", e))?;

        let selected = String::from_utf8_lossy(&output.stdout).trim().to_string();
        if selected.is_empty() {
            Ok(None)
        } else {
            Ok(Some(selected))
        }
    }

    #[cfg(not(target_os = "windows"))]
    {
        Ok(None)
    }
}

/// جلب قائمة بأسماء جميع الطابعات المثبتة في نظام ويندوز لاختيار طابعة الكاشير منها
#[tauri::command]
async fn list_system_printers() -> Result<Vec<String>, String> {
    #[cfg(target_os = "windows")]
    {
        let ps_script = "Add-Type -AssemblyName System.Drawing; [System.Drawing.Printing.PrinterSettings]::InstalledPrinters | ForEach-Object { $_ }";
        let output = Command::new("powershell")
            .args(["-NoProfile", "-NonInteractive", "-Command", ps_script])
            .creation_flags(CREATE_NO_WINDOW)
            .output()
            .map_err(|e| format!("Failed to query system printers: {}", e))?;

        let stdout = String::from_utf8_lossy(&output.stdout);
        let printers: Vec<String> = stdout
            .lines()
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .collect();

        Ok(printers)
    }

    #[cfg(not(target_os = "windows"))]
    {
        Ok(vec!["POS-80-Series".to_string()])
    }
}
/// طباعة الإيصال الحراري (58mm / 80mm) بشكل صامت ومباشر على طابعة الكاشير
#[tauri::command]
async fn print_thermal_receipt_silent(
    printer_name: String,
    receipt_text: String,
    paper_width_mm: Option<u32>,
    font_scale: Option<f64>,
) -> Result<String, String> {
    #[cfg(target_os = "windows")]
    {
        let mut temp_path = std::env::temp_dir();
        temp_path.push("pharmacare_silent_receipt.txt");

        // كتابة نص الإيصال بترميز UTF-8 مع BOM لضمان قراءة الأحرف العربية بشكل سليم 100%
        let mut content_with_bom = vec![0xEF, 0xBB, 0xBF];
        content_with_bom.extend_from_slice(receipt_text.as_bytes());

        fs::write(&temp_path, content_with_bom)
            .map_err(|e| format!("Failed to write temporary receipt file: {}", e))?;

        let file_path_str = temp_path.to_string_lossy().replace("'", "''");
        let clean_printer = printer_name.trim().replace("'", "''");

        let is_58mm = paper_width_mm.unwrap_or(80) <= 60;
        let scale = font_scale.unwrap_or(1.0).clamp(0.85, 1.25);
        let base_font = if is_58mm { 7.8 } else { 9.0 };
        let resolved_font = (base_font * scale * 10.0).round() / 10.0;
        let line_step = ((resolved_font * 1.65).max(12.0) * 10.0).round() / 10.0;
        let right_edge = if is_58mm { 195.0 } else { 270.0 };

        let ps_script = format!(
            r#"
            Add-Type -AssemblyName System.Drawing
            $filePath = '{file_path}'
            $targetPrinter = '{printer}'
            $lines = [System.IO.File]::ReadAllLines($filePath, [System.Text.Encoding]::UTF8)

            if ($targetPrinter -eq '' -or $targetPrinter -match 'PDF|XPS|OneNote|Fax' -or -not ([System.Drawing.Printing.PrinterSettings]::InstalledPrinters -contains $targetPrinter)) {{
                Write-Output 'PRINTER_SKIPPED'
                exit 0
            }}

            $doc = New-Object System.Drawing.Printing.PrintDocument
            $doc.PrinterSettings.PrinterName = $targetPrinter
            $doc.PrintController = New-Object System.Drawing.Printing.StandardPrintController

            $doc.add_PrintPage({{
                param($sender, $e)
                $fontRegular = New-Object System.Drawing.Font('Consolas', [float]{font_size}, [System.Drawing.FontStyle]::Bold)
                $brush = [System.Drawing.Brushes]::Black
                $format = New-Object System.Drawing.StringFormat
                $format.Alignment = [System.Drawing.StringAlignment]::Far

                $y = [float]6
                $rightEdge = [float]{right_edge}
                $lineStep = [float]{line_step}
                $rectH = [float]($lineStep + 4)
                foreach ($line in $lines) {{
                    $rect = New-Object System.Drawing.RectangleF(4, $y, $rightEdge, $rectH)
                    $e.Graphics.DrawString($line, $fontRegular, $brush, $rect, $format)
                    $y += $lineStep
                }}
                $e.HasMorePages = $false
            }})

            $doc.Print()
            "#,
            file_path = file_path_str,
            printer = clean_printer,
            font_size = resolved_font,
            right_edge = right_edge,
            line_step = line_step
        );

        let output = Command::new("powershell")
            .args(["-NoProfile", "-NonInteractive", "-Command", &ps_script])
            .creation_flags(CREATE_NO_WINDOW)
            .output()
            .map_err(|e| format!("Silent print execution failed: {}", e))?;

        if !output.status.success() {
            let err_msg = String::from_utf8_lossy(&output.stderr).to_string();
            return Err(format!("Printer spooler error: {}", err_msg));
        }

        let stdout_str = String::from_utf8_lossy(&output.stdout);
        if stdout_str.contains("PRINTER_SKIPPED") {
            return Ok("PRINTER_SKIPPED".to_string());
        }

        Ok("PRINTED_SILENTLY_OK".to_string())
    }

    #[cfg(not(target_os = "windows"))]
    {
        let _ = (printer_name, receipt_text, paper_width_mm, font_scale);
        Ok("SIMULATED_PRINT_OK".to_string())
    }
}
/// طباعة ملصقات الجرعات الحرارية كصور PNG عالية الدقة متعددة الصفحات بمقاس دقيق بالمليمتر ومعايرة إزاحة
#[tauri::command]
async fn print_dosage_labels_silent(
    printer_name: String,
    label_images_base64: Vec<String>,
    width_mm: f64,
    height_mm: f64,
    offset_x_mm: f64,
    offset_y_mm: f64,
) -> Result<String, String> {
    let clean_printer = printer_name.trim().to_string();
    if clean_printer.is_empty() {
        return Err("يرجى تحديد اسم طابعة الملصقات الحرارية أولاً.".to_string());
    }

    let upper_printer = clean_printer.to_uppercase();
    if upper_printer.contains("PDF")
        || upper_printer.contains("XPS")
        || upper_printer.contains("ONENOTE")
        || upper_printer.contains("FAX")
    {
        return Err(format!(
            "الطابعة ({}) افتراضية وليست طابعة ملصقات حرارية فعلية.",
            clean_printer
        ));
    }

    let valid_images: Vec<String> = label_images_base64
        .into_iter()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .collect();

    if valid_images.is_empty() {
        return Err("لا توجد ملصقات صالحة للطباعة.".to_string());
    }

    let safe_w = width_mm.clamp(15.0, 120.0);
    let safe_h = height_mm.clamp(15.0, 120.0);
    let safe_ox = offset_x_mm.clamp(-15.0, 15.0);
    let safe_oy = offset_y_mm.clamp(-15.0, 15.0);

    #[cfg(target_os = "windows")]
    {
        let job_stamp = std::time::SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_millis())
            .unwrap_or(0);

        let temp_dir = std::env::temp_dir();
        let printer_file = temp_dir.join(format!("pharmacare_lbl_printer_{}.txt", job_stamp));
        let images_file = temp_dir.join(format!("pharmacare_lbl_images_{}.b64", job_stamp));

        fs::write(&printer_file, clean_printer.as_bytes())
            .map_err(|e| format!("Failed to write printer name temp file: {}", e))?;
        fs::write(&images_file, valid_images.join("\n").as_bytes())
            .map_err(|e| format!("Failed to write label images temp file: {}", e))?;

        let printer_path_str = printer_file.to_string_lossy().replace('\'', "''");
        let images_path_str = images_file.to_string_lossy().replace('\'', "''");

        let ps_script = format!(
            r#"
            Add-Type -AssemblyName System.Drawing
            $ErrorActionPreference = 'Stop'

            $targetPrinter = [System.IO.File]::ReadAllText('{printer_path}', [System.Text.Encoding]::UTF8).Trim()
            $installed = @([System.Drawing.Printing.PrinterSettings]::InstalledPrinters)
            if ($installed -notcontains $targetPrinter) {{
                [Console]::Error.WriteLine("PRINTER_NOT_FOUND: $targetPrinter")
                exit 4
            }}

            $b64Lines = @([System.IO.File]::ReadAllLines('{images_path}', [System.Text.Encoding]::UTF8) | Where-Object {{ -not [string]::IsNullOrWhiteSpace($_) }})
            if ($b64Lines.Count -eq 0) {{
                [Console]::Error.WriteLine('NO_LABELS_TO_PRINT')
                exit 5
            }}

            $script:images = New-Object System.Collections.Generic.List[System.Drawing.Image]
            $streams = New-Object System.Collections.Generic.List[System.IO.MemoryStream]
            $doc = $null

            try {{
                foreach ($b64 in $b64Lines) {{
                    $bytes = [System.Convert]::FromBase64String($b64.Trim())
                    $ms = New-Object System.IO.MemoryStream(,$bytes)
                    $streams.Add($ms)
                    $img = [System.Drawing.Image]::FromStream($ms)
                    $script:images.Add($img)
                }}

                $script:wH = [int][Math]::Round(({w_mm} / 25.4) * 100.0)
                $script:hH = [int][Math]::Round(({h_mm} / 25.4) * 100.0)
                $script:oxH = [float](({ox_mm} / 25.4) * 100.0)
                $script:oyH = [float](({oy_mm} / 25.4) * 100.0)
                $script:pageIdx = 0

                $doc = New-Object System.Drawing.Printing.PrintDocument
                $doc.PrinterSettings.PrinterName = $targetPrinter
                $doc.DocumentName = 'PharmaCare Dosage Labels'
                $doc.PrintController = New-Object System.Drawing.Printing.StandardPrintController
                $doc.OriginAtMargins = $false
                $doc.DefaultPageSettings.Landscape = $false
                $doc.DefaultPageSettings.Margins = New-Object System.Drawing.Printing.Margins(0, 0, 0, 0)
                $doc.DefaultPageSettings.PaperSize = New-Object System.Drawing.Printing.PaperSize('PharmaCareLabel', $script:wH, $script:hH)

                $doc.add_PrintPage({{
                    param($sender, $e)
                    $e.Graphics.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
                    $e.Graphics.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
                    $e.Graphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::None

                    $img = $script:images[$script:pageIdx]
                    $destRect = New-Object System.Drawing.RectangleF($script:oxH, $script:oyH, [float]$script:wH, [float]$script:hH)
                    $e.Graphics.DrawImage($img, $destRect)

                    $script:pageIdx++
                    $e.HasMorePages = ($script:pageIdx -lt $script:images.Count)
                }})

                $doc.Print()
                Write-Output "PRINTED_LABELS_OK:$($script:images.Count)"
            }}
            finally {{
                if ($doc) {{ $doc.Dispose() }}
                foreach ($img in $script:images) {{ if ($img) {{ $img.Dispose() }} }}
                foreach ($ms in $streams) {{ if ($ms) {{ $ms.Dispose() }} }}
            }}
            "#,
            printer_path = printer_path_str,
            images_path = images_path_str,
            w_mm = safe_w,
            h_mm = safe_h,
            ox_mm = safe_ox,
            oy_mm = safe_oy,
        );

        let output = Command::new("powershell")
            .args(["-NoProfile", "-NonInteractive", "-Command", &ps_script])
            .creation_flags(CREATE_NO_WINDOW)
            .output();

        let _ = fs::remove_file(&printer_file);
        let _ = fs::remove_file(&images_file);

        let output = output.map_err(|e| format!("Dosage label print execution failed: {}", e))?;

        if !output.status.success() {
            let err_msg = String::from_utf8_lossy(&output.stderr).trim().to_string();
            if err_msg.contains("PRINTER_NOT_FOUND") {
                return Err(format!(
                    "الطابعة ({}) غير مثبّتة أو غير متاحة حالياً في ويندوز.",
                    clean_printer
                ));
            }
            return Err(format!("خطأ في طابعة الملصقات: {}", err_msg));
        }

        Ok(format!("PRINTED_LABELS_OK:{}", valid_images.len()))
    }

    #[cfg(not(target_os = "windows"))]
    {
        let _ = (safe_w, safe_h, safe_ox, safe_oy);
        Ok(format!("SIMULATED_LABELS_OK:{}", valid_images.len()))
    }
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_sql::Builder::default().build())
        .invoke_handler(tauri::generate_handler![
            list_system_printers,
            print_thermal_receipt_silent,
            print_dosage_labels_silent,
            get_default_auto_backup_dir,
            save_auto_backup,
            list_auto_backups,
            read_auto_backup,
            delete_auto_backup,
            open_backup_folder,
            pick_backup_folder
        ])
        .run(tauri::generate_context!())
        .expect("error while running PharmaCare Pro desktop application");
}
#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_list_system_printers_returns_ok() {
        let result = tauri::async_runtime::block_on(list_system_printers());
        assert!(result.is_ok());
    }

    #[test]
    fn test_silent_print_skips_virtual_pdf_printer_safely() {
        let result = tauri::async_runtime::block_on(print_thermal_receipt_silent(
            "Microsoft Print to PDF".to_string(),
            "Test Receipt".to_string(),
            None,
            None,
        ));
        assert!(result.is_ok());
    }
    #[test]
    fn test_dosage_labels_silent_rejects_virtual_printer() {
        let result = tauri::async_runtime::block_on(print_dosage_labels_silent(
            "Microsoft Print to PDF".to_string(),
            vec!["AA==".to_string()],
            50.0,
            30.0,
            0.0,
            0.0,
        ));
        assert!(result.is_err());
    }
}