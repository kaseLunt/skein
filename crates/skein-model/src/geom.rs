//! Vectors in the local east-north-up (ENU) frame, meters.

use core::f64::consts::{PI, TAU};
use core::ops::{Add, AddAssign, Mul, Neg, Sub};
use serde::{Deserialize, Serialize};

/// Horizontal position or vector: east and north, meters.
#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Vec2 {
    pub e: f64,
    pub n: f64,
}

/// Position or vector: east, north and up, meters.
#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Vec3 {
    pub e: f64,
    pub n: f64,
    pub u: f64,
}

impl Vec2 {
    pub const ZERO: Self = Self { e: 0.0, n: 0.0 };

    pub const fn new(e: f64, n: f64) -> Self {
        Self { e, n }
    }

    pub fn dot(self, o: Self) -> f64 {
        self.e * o.e + self.n * o.n
    }

    pub fn norm(self) -> f64 {
        self.dot(self).sqrt()
    }

    pub fn with_up(self, u: f64) -> Vec3 {
        Vec3::new(self.e, self.n, u)
    }

    /// Heading in radians, clockwise from north, in (-π, π].
    pub fn heading(self) -> f64 {
        libm::atan2(self.e, self.n)
    }

    /// Unit vector for a heading measured clockwise from north.
    pub fn from_heading(heading: f64) -> Self {
        Self::new(libm::sin(heading), libm::cos(heading))
    }
}

impl Vec3 {
    pub const ZERO: Self = Self {
        e: 0.0,
        n: 0.0,
        u: 0.0,
    };

    pub const fn new(e: f64, n: f64, u: f64) -> Self {
        Self { e, n, u }
    }

    pub fn dot(self, o: Self) -> f64 {
        self.e * o.e + self.n * o.n + self.u * o.u
    }

    pub fn norm(self) -> f64 {
        self.dot(self).sqrt()
    }

    pub fn horiz(self) -> Vec2 {
        Vec2::new(self.e, self.n)
    }
}

/// Wrap an angle into (-π, π]. Non-finite input returns 0.
pub fn wrap_angle(a: f64) -> f64 {
    if !a.is_finite() {
        return 0.0;
    }
    let mut x = a;
    while x > PI {
        x -= TAU;
    }
    while x <= -PI {
        x += TAU;
    }
    x
}

impl Add for Vec2 {
    type Output = Self;
    fn add(self, o: Self) -> Self {
        Self::new(self.e + o.e, self.n + o.n)
    }
}
impl Sub for Vec2 {
    type Output = Self;
    fn sub(self, o: Self) -> Self {
        Self::new(self.e - o.e, self.n - o.n)
    }
}
impl Mul<f64> for Vec2 {
    type Output = Self;
    fn mul(self, k: f64) -> Self {
        Self::new(self.e * k, self.n * k)
    }
}
impl Neg for Vec2 {
    type Output = Self;
    fn neg(self) -> Self {
        Self::new(-self.e, -self.n)
    }
}
impl AddAssign for Vec2 {
    fn add_assign(&mut self, o: Self) {
        *self = *self + o;
    }
}
impl Add for Vec3 {
    type Output = Self;
    fn add(self, o: Self) -> Self {
        Self::new(self.e + o.e, self.n + o.n, self.u + o.u)
    }
}
impl Sub for Vec3 {
    type Output = Self;
    fn sub(self, o: Self) -> Self {
        Self::new(self.e - o.e, self.n - o.n, self.u - o.u)
    }
}
impl Mul<f64> for Vec3 {
    type Output = Self;
    fn mul(self, k: f64) -> Self {
        Self::new(self.e * k, self.n * k, self.u * k)
    }
}
impl Neg for Vec3 {
    type Output = Self;
    fn neg(self) -> Self {
        Self::new(-self.e, -self.n, -self.u)
    }
}
impl AddAssign for Vec3 {
    fn add_assign(&mut self, o: Self) {
        *self = *self + o;
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use core::f64::consts::FRAC_PI_2;

    #[test]
    fn heading_is_clockwise_from_north() {
        assert!(Vec2::new(0.0, 1.0).heading().abs() < 1e-12);
        assert!((Vec2::new(1.0, 0.0).heading() - FRAC_PI_2).abs() < 1e-12);
        assert!((Vec2::new(0.0, -1.0).heading() - PI).abs() < 1e-12);
        assert!((Vec2::new(-1.0, 0.0).heading() + FRAC_PI_2).abs() < 1e-12);
    }

    #[test]
    fn from_heading_round_trips() {
        for i in -31..=31 {
            let h = f64::from(i) * 0.1;
            let v = Vec2::from_heading(h);
            assert!((v.norm() - 1.0).abs() < 1e-12);
            assert!(wrap_angle(v.heading() - h).abs() < 1e-12);
        }
    }

    #[test]
    fn wrap_angle_stays_in_range() {
        assert!((wrap_angle(2.5 * PI) - FRAC_PI_2).abs() < 1e-12);
        assert_eq!(wrap_angle(-PI), PI);
        assert_eq!(wrap_angle(0.5), 0.5);
        assert_eq!(wrap_angle(f64::NAN), 0.0);
    }

    #[test]
    fn vector_arithmetic() {
        let a = Vec3::new(1.0, 2.0, 3.0);
        let b = Vec3::new(4.0, 6.0, 3.0);
        assert_eq!((b - a).norm(), 5.0);
        assert_eq!(a.horiz().with_up(9.0), Vec3::new(1.0, 2.0, 9.0));
        assert_eq!(-Vec2::new(1.0, -2.0) * 2.0, Vec2::new(-2.0, 4.0));
    }
}
