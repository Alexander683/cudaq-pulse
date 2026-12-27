// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

use std::collections::BTreeSet;

use proc_macro2::{Span, TokenStream};
use quote::{quote, quote_spanned};
use syn::{
    Attribute, BinOp, Block, Error, Expr, ExprRange, FnArg, Ident, ItemFn, Lit, Pat, RangeLimits,
    ReturnType, Stmt, Type, UnOp, ext::IdentExt, spanned::Spanned, visit::Visit,
};

const OVERFLOW: &str = "the static classical cost exceeds the supported count range";

#[derive(Clone, Copy)]
enum Operation {
    Add,
    Mul,
    Div,
    Compare,
    Branch,
    Convert,
    Loop,
}

impl Operation {
    const ALL: [Self; 7] = [
        Self::Add,
        Self::Mul,
        Self::Div,
        Self::Compare,
        Self::Branch,
        Self::Convert,
        Self::Loop,
    ];

    fn path(self) -> TokenStream {
        let variant = match self {
            Self::Add => quote!(Add),
            Self::Mul => quote!(Mul),
            Self::Div => quote!(Div),
            Self::Compare => quote!(Compare),
            Self::Branch => quote!(Branch),
            Self::Convert => quote!(Convert),
            Self::Loop => quote!(Loop),
        };
        quote!(::cudaq_pulse::controller::OpClass::#variant)
    }
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
struct Cost {
    counts: [u64; Operation::Loop as usize],
    size: u64,
    unrolled: u64,
    iterations: u64,
}

impl Cost {
    fn add(&mut self, other: Self) -> Option<()> {
        for (count, other) in self.counts.iter_mut().zip(other.counts) {
            *count = count.checked_add(other)?;
        }
        self.size = self.size.checked_add(other.size)?;
        self.unrolled = self.unrolled.checked_add(other.unrolled)?;
        self.iterations = self.iterations.checked_add(other.iterations)?;
        Some(())
    }

    fn operation(class: Operation) -> Self {
        let mut result = Self {
            size: 1,
            unrolled: 1,
            ..Self::default()
        };
        result.counts[class as usize] = 1;
        result
    }

    fn weight(&self) -> u128 {
        self.counts.into_iter().map(u128::from).sum()
    }

    fn branches(mut condition: Self, then: Self, otherwise: Self) -> Option<Self> {
        let mut longest = if then.weight() >= otherwise.weight() {
            then
        } else {
            otherwise
        };
        longest.size = then.size.checked_add(otherwise.size)?;
        longest.unrolled = then.unrolled.checked_add(otherwise.unrolled)?;
        condition.add(longest)?;
        Some(condition)
    }

    fn repeated(mut self, trips: u64) -> Option<Self> {
        // A rolled loop stores its body once and has one add and branch per trip.
        self.counts[Operation::Add as usize] =
            self.counts[Operation::Add as usize].checked_add(1)?;
        self.counts[Operation::Branch as usize] =
            self.counts[Operation::Branch as usize].checked_add(1)?;
        for count in &mut self.counts {
            *count = count.checked_mul(trips)?;
        }
        self.size = self.size.checked_add(2)?;
        self.unrolled = self.unrolled.checked_mul(trips)?;
        self.iterations = self.iterations.checked_add(1)?.checked_mul(trips)?;
        Some(self)
    }
}

#[derive(Default)]
struct Analyzer {
    scopes: Vec<BTreeSet<String>>,
    first_use: [Option<Span>; Operation::ALL.len()],
    locals: u64,
    loops: u64,
}

impl Analyzer {
    fn operation(&mut self, class: Operation, span: Span) -> Cost {
        self.first_use[class as usize].get_or_insert(span);
        Cost::operation(class)
    }

    fn bind(&mut self, pattern: &Pat, local: bool) -> syn::Result<()> {
        if let Pat::Type(typed) = pattern {
            scalar_type(&typed.ty)?;
            return self.bind(&typed.pat, local);
        }
        let Pat::Ident(binding) = pattern else {
            return Err(Error::new_spanned(
                pattern,
                "classical cost needs a named scalar binding",
            ));
        };
        let name = binding.ident.to_string();
        if binding.by_ref.is_some() || binding.subpat.is_some() || self.in_scope(&name) {
            return Err(Error::new_spanned(
                pattern,
                "a statically costed binding cannot shadow a name or use ref or @",
            ));
        }
        self.scopes
            .last_mut()
            .expect("classical cost scope")
            .insert(name);
        if local {
            self.locals = self
                .locals
                .checked_add(1)
                .ok_or_else(|| Error::new(pattern.span(), OVERFLOW))?;
        }
        Ok(())
    }

    fn in_scope(&self, name: &str) -> bool {
        self.scopes.iter().rev().any(|scope| scope.contains(name))
    }

    fn variable(&self, expression: &Expr) -> syn::Result<()> {
        if let Expr::Path(path) = expression
            && path.qself.is_none()
            && path
                .path
                .get_ident()
                .is_some_and(|name| self.in_scope(&name.to_string()))
        {
            return Ok(());
        }
        Err(Error::new_spanned(
            expression,
            "classical cost needs a local scalar or parameter",
        ))
    }

    fn block(&mut self, block: &Block, function_body: bool) -> syn::Result<Cost> {
        self.scopes.push(BTreeSet::new());
        let result = self.statements(block, function_body);
        self.scopes.pop();
        result
    }

    fn statements(&mut self, block: &Block, function_body: bool) -> syn::Result<Cost> {
        let mut cost = Cost::default();
        for (position, statement) in block.stmts.iter().enumerate() {
            let final_return = function_body && position + 1 == block.stmts.len();
            let next = match statement {
                Stmt::Local(local) => {
                    let init = local
                        .init
                        .as_ref()
                        .filter(|init| init.diverge.is_none())
                        .ok_or_else(|| {
                            Error::new_spanned(
                                local,
                                "classical cost needs an initialized scalar binding",
                            )
                        })?;
                    let cost = self.expression(&init.expr)?;
                    if !matches!(local.pat, Pat::Wild(_)) {
                        self.bind(&local.pat, true)?;
                    }
                    cost
                }
                Stmt::Expr(Expr::Return(expr), _) if final_return => match &expr.expr {
                    Some(value) => self.expression(value)?,
                    None => Cost::default(),
                },
                Stmt::Expr(expr, _) => self.expression(expr)?,
                _ => {
                    return Err(Error::new_spanned(
                        statement,
                        "unsupported statement in a statically costed classical function",
                    ));
                }
            };
            cost.add(next)
                .ok_or_else(|| Error::new(statement.span(), OVERFLOW))?;
        }
        Ok(cost)
    }

    fn expression(&mut self, expression: &Expr) -> syn::Result<Cost> {
        let span = expression.span();
        let overflow = || Error::new(span, OVERFLOW);
        match expression {
            Expr::Lit(value) if matches!(value.lit, Lit::Int(_) | Lit::Float(_) | Lit::Bool(_)) => {
                Ok(Cost::default())
            }
            Expr::Path(_) => {
                self.variable(expression)?;
                Ok(Cost::default())
            }
            Expr::Tuple(tuple) if tuple.elems.is_empty() => Ok(Cost::default()),
            Expr::Paren(value) => self.expression(&value.expr),
            Expr::Group(value) => self.expression(&value.expr),
            Expr::Block(value) if value.label.is_none() => self.block(&value.block, false),
            Expr::Assign(value) => {
                self.variable(&value.left)?;
                self.expression(&value.right)
            }
            Expr::Binary(value) => {
                let (class, assignment) = binary_operation(&value.op).ok_or_else(|| {
                    Error::new(
                        value.op.span(),
                        "unsupported operator in a statically costed classical function",
                    )
                })?;
                if assignment {
                    self.variable(&value.left)?;
                } else if literal_arithmetic(expression) {
                    return Ok(Cost::default());
                }
                let mut cost = self.expression(&value.left)?;
                cost.add(self.expression(&value.right)?)
                    .ok_or_else(overflow)?;
                cost.add(self.operation(class, value.op.span()))
                    .ok_or_else(overflow)?;
                Ok(cost)
            }
            Expr::Unary(value) if matches!(value.op, UnOp::Neg(_)) => {
                let mut cost = self.expression(&value.expr)?;
                cost.add(self.operation(Operation::Add, value.op.span()))
                    .ok_or_else(overflow)?;
                Ok(cost)
            }
            Expr::Cast(value) => {
                scalar_type(&value.ty)?;
                let mut cost = self.expression(&value.expr)?;
                cost.add(self.operation(Operation::Convert, value.as_token.span))
                    .ok_or_else(overflow)?;
                Ok(cost)
            }
            Expr::If(value) => {
                let mut condition = self.expression(&value.cond)?;
                condition
                    .add(self.operation(Operation::Branch, value.if_token.span))
                    .ok_or_else(overflow)?;
                let then = self.block(&value.then_branch, false)?;
                let otherwise = match &value.else_branch {
                    Some((_, otherwise)) => self.expression(otherwise)?,
                    None => Cost::default(),
                };
                Cost::branches(condition, then, otherwise).ok_or_else(overflow)
            }
            Expr::ForLoop(value) if value.label.is_none() => {
                let trips = range_length(&value.expr)?;
                self.loops = self.loops.checked_add(1).ok_or_else(overflow)?;
                self.first_use[Operation::Loop as usize].get_or_insert(value.for_token.span);
                self.scopes.push(BTreeSet::new());
                if matches!(*value.pat, Pat::Wild(_)) {
                    self.locals = self.locals.checked_add(1).ok_or_else(overflow)?;
                } else {
                    self.bind(&value.pat, true)?;
                }
                let body = self.block(&value.body, false)?;
                self.scopes.pop();
                body.repeated(trips).ok_or_else(overflow)
            }
            _ => Err(Error::new_spanned(
                expression,
                "unsupported expression in a statically costed classical function",
            )),
        }
    }
}

fn scalar_type(ty: &Type) -> syn::Result<TokenStream> {
    if let Type::Path(path) = ty
        && path.qself.is_none()
        && let Some(name) = path.path.get_ident()
        && matches!(
            name.to_string().as_str(),
            "bool"
                | "i8"
                | "i16"
                | "i32"
                | "i64"
                | "i128"
                | "isize"
                | "u8"
                | "u16"
                | "u32"
                | "u64"
                | "u128"
                | "usize"
                | "f32"
                | "f64"
        )
    {
        return Ok(quote!(::core::primitive::#name));
    }
    Err(Error::new_spanned(
        ty,
        "classical cost needs a primitive integer, float, or bool type",
    ))
}

fn binary_operation(operation: &BinOp) -> Option<(Operation, bool)> {
    match operation {
        BinOp::Add(_) | BinOp::Sub(_) => Some((Operation::Add, false)),
        BinOp::AddAssign(_) | BinOp::SubAssign(_) => Some((Operation::Add, true)),
        BinOp::Mul(_) => Some((Operation::Mul, false)),
        BinOp::MulAssign(_) => Some((Operation::Mul, true)),
        BinOp::Div(_) | BinOp::Rem(_) => Some((Operation::Div, false)),
        BinOp::DivAssign(_) | BinOp::RemAssign(_) => Some((Operation::Div, true)),
        BinOp::Eq(_) | BinOp::Ne(_) | BinOp::Lt(_) | BinOp::Le(_) | BinOp::Gt(_) | BinOp::Ge(_) => {
            Some((Operation::Compare, false))
        }
        _ => None,
    }
}

fn literal_arithmetic(expression: &Expr) -> bool {
    match expression {
        Expr::Lit(value) => matches!(value.lit, Lit::Int(_) | Lit::Float(_)),
        Expr::Paren(value) => literal_arithmetic(&value.expr),
        Expr::Group(value) => literal_arithmetic(&value.expr),
        Expr::Unary(value) if matches!(value.op, UnOp::Neg(_)) => literal_arithmetic(&value.expr),
        Expr::Binary(value)
            if matches!(value.op, BinOp::Add(_) | BinOp::Sub(_) | BinOp::Mul(_)) =>
        {
            literal_arithmetic(&value.left) && literal_arithmetic(&value.right)
        }
        _ => false,
    }
}

fn signed_literal(value: &Expr) -> Option<i128> {
    match value {
        Expr::Lit(literal) => match &literal.lit {
            Lit::Int(value) => value.base10_parse::<u64>().ok().map(i128::from),
            _ => None,
        },
        Expr::Paren(value) => signed_literal(&value.expr),
        Expr::Group(value) => signed_literal(&value.expr),
        Expr::Unary(value) if matches!(value.op, UnOp::Neg(_)) => {
            signed_literal(&value.expr)?.checked_neg()
        }
        _ => None,
    }
}

fn range_length(expression: &Expr) -> syn::Result<u64> {
    let error = || {
        Error::new_spanned(
            expression,
            "a statically costed loop needs a fixed integer literal range",
        )
    };
    let Expr::Range(ExprRange {
        start, end, limits, ..
    }) = expression
    else {
        return Err(error());
    };
    let (start, end) = (
        start.as_deref().and_then(signed_literal),
        end.as_deref().and_then(signed_literal),
    );
    let (Some(start), Some(end)) = (start, end) else {
        return Err(error());
    };
    let inclusive = i128::from(matches!(limits, RangeLimits::Closed(_)));
    u64::try_from((end - start + inclusive).max(0))
        .map_err(|_| Error::new(expression.span(), OVERFLOW))
}

#[derive(Default)]
struct BodyAttribute(Option<Span>);

impl Visit<'_> for BodyAttribute {
    fn visit_attribute(&mut self, attribute: &Attribute) {
        self.0.get_or_insert(attribute.span());
    }
}

pub fn expand(summary: Ident, function: ItemFn) -> syn::Result<TokenStream> {
    let signature = &function.sig;
    if matches!(signature.safety, syn::Safety::Unsafe(_))
        || signature.asyncness.is_some()
        || signature.abi.is_some()
        || !signature.generics.params.is_empty()
        || signature.generics.where_clause.is_some()
        || signature.variadic.is_some()
    {
        return Err(Error::new_spanned(
            signature,
            "classical cost needs a safe, synchronous function with concrete scalar types",
        ));
    }
    if summary.unraw() == signature.ident.unraw() {
        return Err(Error::new(
            summary.span(),
            "name the cost summary differently from the callback",
        ));
    }
    let mut attributes = BodyAttribute::default();
    attributes.visit_block(&function.block);
    if let Some(span) = attributes.0 {
        return Err(Error::new(
            span,
            "attributes in a statically costed classical body are unsupported",
        ));
    }
    let mut analyzer = Analyzer {
        scopes: vec![BTreeSet::new()],
        ..Analyzer::default()
    };
    let mut args = Vec::new();
    for input in &signature.inputs {
        let FnArg::Typed(input) = input else {
            return Err(Error::new_spanned(
                input,
                "classical cost needs a free function",
            ));
        };
        if let Some(attribute) = input.attrs.first() {
            return Err(Error::new_spanned(
                attribute,
                "attributes on statically costed parameters are unsupported",
            ));
        }
        analyzer.bind(&input.pat, false)?;
        args.push(scalar_type(&input.ty)?);
    }
    let result = match &signature.output {
        ReturnType::Default => quote!(()),
        ReturnType::Type(_, ty) if matches!(&**ty, Type::Tuple(tuple) if tuple.elems.is_empty()) => {
            quote!(())
        }
        ReturnType::Type(_, ty) => scalar_type(ty)?,
    };
    let cost = analyzer.block(&function.block, true)?;
    let inputs = Operation::ALL
        .into_iter()
        .zip(cost.counts)
        .filter_map(|(class, count)| {
            let class = class.path();
            (count != 0).then(|| {
                quote! {
                    let ops = ops.replace(#class, #count).expect("counted operation class");
                }
            })
        });
    let name = &signature.ident;
    let callable = name.unraw().to_string();
    let places = Operation::ALL.into_iter().zip(analyzer.first_use).filter_map(|(class, span)| {
        let class = class.path();
        span.map(|span| quote_spanned! {span=> (#class, ::std::format!("{} line {}", #callable, ::core::line!())) })
    });
    let Cost {
        size,
        unrolled,
        iterations,
        ..
    } = cost;
    let Analyzer { locals, loops, .. } = analyzer;
    let visibility = &function.vis;
    let gates = function
        .attrs
        .iter()
        .filter(|attr| attr.path().is_ident("cfg"));
    Ok(quote! {
        #function

        #(#gates)*
        #[doc = "Return the static controller cost summary of the classical function."]
        #visibility fn #summary() -> ::cudaq_pulse::controller::FunctionCost {
            let _: fn(#(#args),*) -> #result = #name;
            let ops = ::cudaq_pulse::controller::OpCounts::default();
            #(#inputs)*
            ::cudaq_pulse::controller::FunctionCost {
                name: ::std::string::String::from(#callable),
                ops,
                size: #size,
                local_count: #locals,
                loop_count: #loops,
                helpers: ::std::vec::Vec::new(),
                violations: ::std::vec::Vec::new(),
                iteration_count: #iterations,
                unrolled_size: #unrolled,
                uses: ::std::collections::BTreeMap::from([#(#places),*]),
            }
        }
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use syn::parse_quote;

    fn analyze(block: Block) -> syn::Result<(Cost, Analyzer)> {
        let mut analyzer = Analyzer {
            scopes: vec![BTreeSet::new()],
            ..Analyzer::default()
        };
        analyzer.bind(&parse_quote!(x), false)?;
        let cost = analyzer.block(&block, true)?;
        Ok((cost, analyzer))
    }

    #[test]
    fn stores_both_arms_and_counts_the_longer_path() {
        let (cost, analyzer) = analyze(parse_quote! {{
            let mut total = x;
            for index in 2..5 {
                if total > index {
                    total += index;
                } else {
                    total *= x + index;
                }
            }
            total
        }})
        .unwrap();
        assert_eq!(cost.counts, [6, 3, 0, 3, 6, 0]);
        assert_eq!((cost.size, cost.unrolled, cost.iterations), (7, 15, 3));
        assert_eq!((analyzer.locals, analyzer.loops), (2, 1));
        assert!(analyzer.first_use[Operation::Loop as usize].is_some());
    }

    #[test]
    fn folds_literal_arithmetic_and_retains_both_arms_in_a_tie() {
        let (cost, analyzer) = analyze(parse_quote! {{
            let scale = 2 * 3;
            if x > 0 { x + scale } else { x * scale }
        }})
        .unwrap();
        assert_eq!(cost.counts, [1, 0, 0, 1, 1, 0]);
        assert_eq!((cost.size, cost.unrolled, analyzer.locals), (4, 4, 1));
        assert!(analyzer.first_use[Operation::Mul as usize].is_some());
    }

    #[test]
    fn nested_inclusive_ranges_charge_their_own_bookkeeping() {
        let (cost, analyzer) = analyze(parse_quote! {{
            let mut sum = x;
            for outer in -1..=0 {
                for inner in 1..=3 {
                    sum += outer + inner;
                }
            }
            return sum;
        }})
        .unwrap();
        assert_eq!(cost.counts, [20, 0, 0, 0, 8, 0]);
        assert_eq!((cost.size, cost.unrolled, cost.iterations), (6, 12, 8));
        assert_eq!((analyzer.locals, analyzer.loops), (3, 2));
    }

    #[test]
    fn refuses_forms_without_a_static_scalar_cost() {
        for block in [
            parse_quote!({
                for index in 0..x {
                    index;
                }
                x
            }),
            parse_quote!({
                while x > 0 {}
                x
            }),
            parse_quote!({ callback(x) }),
            parse_quote!({
                if x > 0 {
                    return x;
                }
                0
            }),
            parse_quote!({
                let x = 1;
                x
            }),
            parse_quote!({ untracked + x }),
        ] {
            assert!(analyze(block).is_err());
        }
        let conditional: ItemFn = parse_quote! {
            fn cost(x: i64) -> i64 { #[cfg(any())] let y = x * 2; x }
        };
        assert!(expand(parse_quote!(summary), conditional).is_err());
    }
}
