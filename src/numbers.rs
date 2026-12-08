use crate::lookup::normalize_phone;

fn separator(ch: char) -> bool {
    ch.is_whitespace() || matches!(ch, ',' | '，' | ';' | '；' | '、')
}

/// Prefer a single formatted number. Expand a cell only if every part can
/// independently be read as a complete mainland mobile number.
pub(crate) fn batch_values(raw: &str) -> Vec<&str> {
    if normalize_phone(raw).is_some() {
        return vec![raw];
    }
    let mut rest = raw.trim_matches(separator);
    let mut values = Vec::new();
    while !rest.is_empty() {
        let mut found = None;
        for end in rest
            .char_indices()
            .filter_map(|(offset, ch)| separator(ch).then_some(offset))
            .chain(std::iter::once(rest.len()))
        {
            // Limit speculative parsing on long free-text cells.
            if end > 192 {
                break;
            }
            let candidate = &rest[..end];
            if normalize_phone(candidate).is_some() {
                found = Some((candidate, end));
                break;
            }
        }
        let Some((part, end)) = found else {
            return vec![raw];
        };
        values.push(part);
        rest = rest[end..].trim_start_matches(separator);
    }
    if values.len() > 1 { values } else { vec![raw] }
}

pub(crate) fn is_header(value: &str) -> bool {
    matches!(
        value.trim().to_ascii_lowercase().as_str(),
        "phone" | "mobile" | "number"
    ) || matches!(
        value.trim(),
        "手机号" | "手机号码" | "手机" | "号码" | "电话" | "电话号码"
    )
}

pub(crate) fn scientific_phone(value: &str) -> Option<String> {
    let value = value.trim();
    let exponent_mark = value.find(['e', 'E'])?;
    let (mantissa, exponent) = value.split_at(exponent_mark);
    let exponent: i32 = exponent.get(1..)?.parse().ok()?;
    if !(-20..=20).contains(&exponent) {
        return None;
    }
    let (integer, fractional) = mantissa.split_once('.').unwrap_or((mantissa, ""));
    if integer.is_empty()
        || !integer.bytes().all(|byte| byte.is_ascii_digit())
        || !fractional.bytes().all(|byte| byte.is_ascii_digit())
    {
        return None;
    }
    let decimal_position = i32::try_from(integer.len()).ok()? + exponent;
    if decimal_position != 11 {
        return None;
    }
    let digits = format!("{integer}{fractional}");
    if digits.len() < 11 || !digits[11..].bytes().all(|byte| byte == b'0') {
        return None;
    }
    Some(digits[..11].to_owned())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keeps_one_number_or_an_invalid_field_intact() {
        for value in [
            "",
            " +86 132 1300 0000 ",
            "13213000000 1234",
            "号码 13213000000",
            "1321300000013213000001",
        ] {
            assert_eq!(batch_values(value), vec![value]);
        }
    }

    #[test]
    fn splits_only_at_unambiguous_boundaries() {
        assert_eq!(
            batch_values(" +86 132 1300 0000　0086 13213000001、13213000002 "),
            vec!["+86 132 1300 0000", "0086 13213000001", "13213000002"]
        );
        assert_eq!(
            batch_values("13213000000\n13213000000"),
            vec!["13213000000", "13213000000"]
        );
    }
}
